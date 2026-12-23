import { Paper, type Vec3 } from "./paper.ts";
import { RECEIPT_WIDTH, drawPad, drawReceipt, drawScreen, receiptHeight, type Receipt } from "./receipts.ts";
import { createRenderer, type Renderer, type Sheet } from "./renderer.ts";
import { HALF_HEIGHT, PAD, PAPER_HALF_WIDTH, SLOT_Y, SLOT_Z } from "./shaders.ts";
import { sound } from "./sound.ts";

/** The receipt printer, as the pages see it. */
export interface Machine {
  /** Writes on the small display. */
  show(small: string, big: string): void;
  /** Tears off the last receipt and prints this one, line by line. */
  print(receipt: Receipt, done?: () => void): void;
  /** Tears off the last receipt and loads this one, to be fed out with `feed`. */
  load(receipt: Receipt): void;
  /** How much of a loaded receipt should be out, from 0 to 1. */
  feed(share: number): void;
  /** Changes the ink on the receipt that is out now. */
  redraw(receipt: Receipt): void;
  /** A finger on the pad: `done` runs if it stays for `secs`. */
  hold(secs: number, done: () => void): void;
  /** The finger came off. True if that was too early. */
  release(): boolean;
  /** The pad glows blue once a fingerprint is accepted, and pulses while waiting for one. */
  pad(state: "idle" | "waiting" | "accepted"): void;
  stop(): void;
}
export interface Parts { stage: HTMLElement; canvas: HTMLCanvasElement; pad: HTMLElement }

/** Pages narrower than this stack the machine above the words. The same number is in shop.css. */
export const PHONE = 896;
const LINE = 15, LINE_SECS = 0.042, TEAR_SLACK = 60;
const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

export function createMachine(parts: Parts): Machine {
  const renderer = createRenderer(parts.canvas);
  return renderer ? new GlossyMachine(parts, renderer) : new FlatMachine(parts);
}

/** A number that moves to its target like a weight on a spring. */
class Spring {
  speed = 0;
  now: number;
  to: number;
  private stiffness: number;
  private damping: number;
  constructor(now: number, to: number, stiffness: number, damping: number) {
    this.now = now;
    this.to = to;
    this.stiffness = stiffness;
    this.damping = damping;
  }
  step(dt: number): void {
    for (let i = 0; i < 3; i++) {
      this.speed += ((this.to - this.now) * this.stiffness - this.speed * this.damping) * dt / 3;
      this.now += this.speed * dt / 3;
    }
  }
}
type Loaded = Sheet & { picture: HTMLCanvasElement; target: number | null };

class GlossyMachine implements Machine {
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly off = new AbortController();
  private phone = false;
  private at = { x: 0, y: 0, unit: 200 };
  private size = { w: 0, h: 0 };
  private quality = 1;
  private slow = 0;
  private screenPicture = drawScreen("", "");
  private screen: WebGLTexture;
  private fingerprint: WebGLTexture;
  private parts: Parts;
  private renderer: Renderer;
  private sheets: Loaded[] = [];
  private current: Loaded | null = null;
  private printing: { sheet: Loaded; time: number; line: number; done: (() => void) | undefined } | null = null;
  private waitingToPrint: { left: number; start: () => void } | null = null;
  private holding: { time: number; secs: number; done: () => void } | null = null;
  private padState: "idle" | "waiting" | "accepted" = "idle";
  private drag: { dx: number; dy: number } | null = null;
  private mouse = { x: 0, y: 0 };
  private yaw = new Spring(-0.12, -0.1, 40, 9);
  private pitch = new Spring(0.05, 0.05, 40, 9);
  private drop = new Spring(-40, 0, 90, 12);
  private press = new Spring(0, 0, 240, 18);
  private glow = new Spring(0, 0, 60, 12);
  private clock = 0;
  private last = performance.now();
  private frameId = 0;
  private inView = true;

  constructor(parts: Parts, renderer: Renderer) {
    this.parts = parts;
    this.renderer = renderer;
    this.screen = renderer.texture(this.screenPicture);
    this.fingerprint = renderer.texture(drawPad());
    this.layout();
    this.listen();
    this.frameId = requestAnimationFrame(this.frame);
  }

  show(small: string, big: string): void {
    this.screenPicture = drawScreen(small, big);
    this.renderer.paint(this.screen, this.screenPicture);
  }
  print(receipt: Receipt, done?: () => void): void {
    const left = this.current ? 0.38 : 0;
    this.tear();
    this.waitingToPrint = { left, start: () => { this.printing = { sheet: this.insert(receipt), time: 0, line: 0, done }; } };
  }
  load(receipt: Receipt): void {
    this.tear();
    this.insert(receipt).target = 0;
  }
  feed(share: number): void { if (this.current?.target != null) this.current.target = clamp(share); }
  redraw(receipt: Receipt): void {
    if (!this.current) return;
    this.current.picture = drawReceipt(receipt);
    this.renderer.paint(this.current.ink, this.current.picture);
  }
  hold(secs: number, done: () => void): void { this.holding = { time: 0, secs, done }; this.press.to = 1; }
  release(): boolean {
    const early = this.holding !== null;
    this.holding = null;
    this.press.to = 0;
    return early;
  }
  pad(state: "idle" | "waiting" | "accepted"): void { this.padState = state; this.glow.to = state === "accepted" ? 1 : 0; }
  stop(): void { cancelAnimationFrame(this.frameId); this.off.abort(); }

  private insert(receipt: Receipt): Loaded {
    const width = this.at.unit * PAPER_HALF_WIDTH * 2, picture = drawReceipt(receipt);
    const paper = new Paper(width, receiptHeight(receipt) * width / RECEIPT_WIDTH);
    const sheet: Loaded = { paper, ink: this.renderer.texture(picture), picture, target: null };
    this.sheets.push(sheet);
    return (this.current = sheet);
  }
  private tear(): void {
    const s = this.current;
    this.current = this.printing = this.waitingToPrint = this.drag = null;
    if (!s) return;
    if (s.paper.out > 20) { s.paper.tear(); sound.tear(); } else s.paper.fade = 0;
  }

  private layout(): void {
    const box = this.parts.stage.getBoundingClientRect(), w = box.width, h = innerHeight;
    const wasPhone = this.phone;
    this.phone = innerWidth < PHONE;
    // A phone's address bar slides in and out while scrolling. That is not worth a new layout.
    if (this.phone && wasPhone && w === this.size.w && Math.abs(h - this.size.h) < 120) return;
    this.size = { w, h };
    const unit = this.phone ? Math.min(w * 0.42, (box.height - 112) / 2.22) : Math.min(w * 0.205, (box.height - 135) / 2.47);
    const top = this.phone ? 74 : Math.max(110, box.height * 0.115);
    this.at = { unit, x: w * (this.phone ? 0.5 : 0.735), y: top + unit * HALF_HEIGHT };
    this.renderer.resize(w, h, Math.min(devicePixelRatio, 2) * this.quality);
    if (this.current) this.current.paper.resize(unit * PAPER_HALF_WIDTH * 2);
    const d = unit * PAD.radius * 2;
    Object.assign(this.parts.pad.style, {
      width: `${d}px`, height: `${d}px`, left: `${this.at.x + unit * PAD.x - d / 2}px`, top: `${this.at.y - unit * PAD.y - d / 2}px`,
    });
  }

  private listen(): void {
    const { canvas, stage } = this.parts, signal = this.off.signal;
    const spot = (e: PointerEvent) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    addEventListener("resize", () => this.layout(), { signal });
    addEventListener("pointermove", (e) => { this.mouse = { x: e.clientX / innerWidth * 2 - 1, y: e.clientY / innerHeight * 2 - 1 }; }, { signal });

    canvas.addEventListener("pointerdown", (e) => {
      const p = spot(e), on = this.paperAt(p);
      if (!on || !this.current) return;
      this.drag = { dx: on.x - p.x, dy: on.y - p.y };
      this.current.paper.grab = { s: on.s, x: on.x, y: on.y };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
    }, { signal });
    canvas.addEventListener("pointermove", (e) => {
      const p = spot(e), paper = this.current?.paper;
      if (this.drag && paper?.grab) return this.pull(paper, p.x + this.drag.dx, p.y + this.drag.dy);
      const on = this.paperAt(p);
      canvas.style.cursor = on ? "grab" : "";
      if (on) paper!.nudge(on.s, -clamp(Math.hypot(e.movementX, e.movementY), 0, 16) * 0.035, clamp(e.movementX, -14, 14) * 0.022);
    }, { signal });
    for (const end of ["pointerup", "pointercancel"] as const) {
      canvas.addEventListener(end, () => {
        this.drag = null;
        this.drop.to = 0;
        if (this.current) this.current.paper.grab = null;
        canvas.style.cursor = "";
      }, { signal });
    }

    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); cancelAnimationFrame(this.frameId); }, { signal });
    canvas.addEventListener("webglcontextrestored", () => this.restore(), { signal });
    const watcher = new IntersectionObserver(([entry]) => { this.inView = entry!.isIntersecting; });
    watcher.observe(stage);
    signal.addEventListener("abort", () => watcher.disconnect());
  }
  /** Follows the hand. Pulled further than it can reach, the paper tears. */
  private pull(paper: Paper, x: number, y: number): void {
    paper.grab!.x = x;
    paper.grab!.y = y;
    const slack = Math.hypot(x - this.at.x, y - (this.at.y - SLOT_Y * this.at.unit)) - (paper.out - paper.grab!.s);
    this.drop.to = clamp(slack * 0.12, 0, 9);
    if (slack < TEAR_SLACK || this.printing) return;
    this.drop.to = 0;
    this.drop.speed -= 160;
    this.tear();
    this.parts.canvas.style.cursor = "";
  }
  private paperAt(p: { x: number; y: number }) {
    const paper = this.current?.paper;
    if (!paper || Math.abs((paper.points[0]?.x ?? Infinity) - p.x) > paper.width) return null;
    const near = paper.points.slice(0, -2).filter((q) => Math.abs(q.x - p.x) < paper.width / 2 && Math.abs(q.y - p.y) < 24);
    return near.sort((a, b) => Math.abs(a.y - p.y) - Math.abs(b.y - p.y))[0] ?? null;
  }
  private restore(): void {
    const renderer = createRenderer(this.parts.canvas);
    if (!renderer) return;
    this.renderer = renderer;
    this.screen = renderer.texture(this.screenPicture);
    this.fingerprint = renderer.texture(drawPad());
    for (const s of this.sheets) s.ink = renderer.texture(s.picture);
    renderer.resize(this.size.w, this.size.h, Math.min(devicePixelRatio, 2) * this.quality);
    this.frameId = requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    this.frameId = requestAnimationFrame(this.frame);
    const took = (now - this.last) / 1000, dt = Math.min(took, 0.033);
    this.last = now;
    this.clock += dt;
    this.progress(dt);
    if (!this.inView) return;
    this.watchSpeed(took);

    const turn = this.move(dt), slot = this.slotIn(turn);
    for (const s of this.sheets) {
      const middle = s.paper.points[s.paper.points.length >> 1]!, gone = this.size.h * (this.phone ? 0.4 : 0.72);
      if (s.paper.torn && middle.y > gone) s.paper.fade = Math.max(0, s.paper.fade - dt * 3.2);
      s.paper.step(dt, this.calm ? 0 : this.clock, slot);
    }
    for (const s of this.sheets) if (s !== this.current && s.paper.fade === 0) this.renderer.free(s.ink);
    this.sheets = this.sheets.filter((s) => s === this.current || s.paper.fade > 0);

    const reading = this.holding ? this.holding.time / this.holding.secs : this.padState === "waiting" ? 0.45 + 0.4 * Math.sin(this.clock * 4) : 0;
    const buzz = this.printing && !this.calm ? Math.sin(this.clock * 190) * 0.5 : 0;
    this.renderer.draw({
      ...this.at, y: this.at.y + this.drop.now + buzz, turn, lamp: [-this.yaw.now * 1.5, this.pitch.now * 1.4],
      pad: [reading, 0.5 + 0.5 * Math.sin(this.clock * 2), clamp(this.glow.now)],
    }, this.screen, this.fingerprint, this.sheets);
  };

  private progress(dt: number): void {
    const { holding, waitingToPrint: next } = this;
    if (holding && (holding.time += dt) > holding.secs) { this.release(); holding.done(); }
    if (next && (next.left -= dt) <= 0) { this.waitingToPrint = null; next.start(); }

    const p = this.printing;
    if (p) { // one line at a time, with a short stop after each
      p.time += dt * (this.calm ? 4 : 1);
      const lines = Math.floor(p.time / LINE_SECS), within = clamp((p.time / LINE_SECS - lines) * 1.7);
      if (lines > p.line) {
        p.line = lines;
        if (lines % 2) sound.line();
        p.sheet.paper.nudge(p.sheet.paper.out / 2, (Math.random() - 0.5) * 0.5, 0);
      }
      p.sheet.paper.feed((lines + within) * LINE * p.sheet.paper.width / RECEIPT_WIDTH);
      if (p.sheet.paper.out >= p.sheet.paper.length) { this.printing = null; p.done?.(); }
    }
    const s = this.current;
    if (s && s.target !== null) {
      const { paper } = s, before = Math.floor(paper.out / LINE);
      paper.feed(paper.out + (s.target * paper.length - paper.out) * (1 - Math.exp(-dt * 7)));
      if (Math.floor(paper.out / LINE) !== before) sound.line();
    }
  }
  /** Leans the machine a little towards the mouse. Returns the turn as a 3x3 matrix, by columns. */
  private move(dt: number): number[] {
    this.yaw.to = (this.phone ? 0 : -0.1) + this.mouse.x * 0.15 + (this.calm ? 0 : Math.sin(this.clock * 0.5) * 0.018);
    this.pitch.to = 0.05 + this.mouse.y * 0.09 + this.press.now * 0.035;
    for (const s of [this.yaw, this.pitch, this.drop, this.press, this.glow]) s.step(dt);
    const [sp, cp, sy, cy] = [Math.sin(this.pitch.now), Math.cos(this.pitch.now), Math.sin(this.yaw.now), Math.cos(this.yaw.now)];
    return [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy];
  }
  private slotIn(turn: number[]): Vec3 {
    const { x, y, unit } = this.at, along = (row: number) => turn[3 + row]! * SLOT_Y + turn[6 + row]! * SLOT_Z;
    return [x + unit * along(0), y + this.drop.now - unit * along(1), unit * along(2)];
  }
  /** On a slow device, draws fewer pixels rather than fewer frames. */
  private watchSpeed(took: number): void {
    if (took > 0.2) return; // the tab was asleep
    this.slow = this.slow * 0.95 + (took > 0.03 ? 0.05 : 0);
    if (this.slow < 0.6 || this.quality < 0.5) return;
    this.slow = 0;
    this.quality *= 0.75;
    this.renderer.resize(this.size.w, this.size.h, Math.min(devicePixelRatio, 2) * this.quality);
  }
}

/** The same machine without a graphics chip: a plain black panel and a still receipt. */
class FlatMachine implements Machine {
  private readonly small = document.createElement("span");
  private readonly big = document.createElement("b");
  private readonly slot = document.createElement("div");
  private parts: Parts;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private holding: ReturnType<typeof setTimeout> | null = null;

  constructor(parts: Parts) {
    this.parts = parts;
    const screen = document.createElement("div");
    screen.className = "flat-screen";
    screen.append(this.small, this.big);
    this.slot.className = "flat-paper";
    parts.stage.classList.add("flat");
    parts.stage.append(screen, this.slot);
  }
  show(small: string, big: string): void { this.small.textContent = small; this.big.textContent = big; }
  print(receipt: Receipt, done?: () => void): void {
    this.redraw(receipt);
    if (done) this.wait(600, done);
  }
  load(receipt: Receipt): void { this.redraw(receipt); }
  feed(): void { /* the whole receipt is always out */ }
  redraw(receipt: Receipt): void { this.slot.replaceChildren(drawReceipt(receipt)); }
  hold(secs: number, done: () => void): void { this.holding = this.wait(secs * 1000, () => { this.holding = null; done(); }); }
  release(): boolean {
    if (!this.holding) return false;
    clearTimeout(this.holding);
    this.holding = null;
    return true;
  }
  pad(state: string): void { this.parts.pad.dataset.state = state; }
  stop(): void {
    this.timers.forEach(clearTimeout);
    this.parts.stage.classList.remove("flat");
    this.parts.stage.querySelector(".flat-screen")?.remove();
    this.slot.remove();
  }
  private wait(ms: number, then: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); then(); }, ms);
    this.timers.add(t);
    return t;
  }
}
