export type Vec3 = [number, number, number];
/** A point on the paper's centre line, and how far it is from the bottom edge along the paper. */
export interface Point { x: number; y: number; z: number; s: number }

const STEP = 12;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/**
 * One receipt. Each short length keeps the angle it leans at, tied to its neighbours like stiff paper
 * and drawn back to vertical by its own weight, so it sways and curls but can never crumple.
 * Units are CSS pixels, y down, z towards you. Point 0 is the bottom edge.
 */
export class Paper {
  width: number;
  length: number;
  points: Point[] = [];
  /** How much has come out of the slot. */
  out = 0;
  torn = false;
  fade = 1;
  /** A held spot, `s` from the bottom edge, and where the hand is. */
  grab: { s: number; x: number; y: number } | null = null;
  private lean: Float32Array;
  private rate: Float32Array;
  private swing = 0;
  private swingRate = 0;
  private twist = 0;
  private twistRate = 0;
  private age = 0;
  private middle: Vec3 = [0, 0, 0];
  private speed: Vec3 = [0, 0, 0];
  private spin = 0;

  constructor(width: number, length: number) {
    this.width = width;
    this.length = length;
    this.lean = new Float32Array(Math.ceil(length / STEP) + 2).fill(0.1);
    this.rate = new Float32Array(this.lean.length);
  }

  resize(width: number): void {
    const k = width / this.width;
    this.width = width;
    this.length *= k;
    this.out *= k;
    this.lean = new Float32Array(Math.ceil(this.length / STEP) + 2).fill(0.1);
    this.rate = new Float32Array(this.lean.length);
  }

  feed(out: number): void { this.out = clamp(out, 0, this.length); }

  /** A brush of the hand at `s`: pushes it back, and swings it sideways. */
  nudge(s: number, push: number, side: number): void {
    for (let i = 0; i < this.rate.length; i++) {
      this.rate[i] = clamp(this.rate[i]! + push * Math.exp(-((i * STEP - s) ** 2) / 4200), -1.5, 1.5);
    }
    this.swingRate += side * 0.35;
    this.twistRate += side;
  }

  tear(): void {
    const m = this.points[this.points.length >> 1];
    if (!m) return;
    this.torn = true;
    this.length = this.out;
    this.grab = null;
    this.middle = [m.x, m.y, m.z];
    this.speed = [this.swingRate * 260 + (Math.random() - 0.5) * 160, 120, 60];
    this.spin = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.4);
  }

  step(dt: number, time: number, slot: Vec3): void {
    const count = Math.min(this.lean.length, Math.ceil(this.out / STEP) + 1);
    for (let k = 0; k < 3; k++) this.bend(dt / 3, time, slot, count);
    if (this.torn) this.fall(dt);
    this.place(slot, count);
  }

  /** Which way the paper runs from left to right, `up` of the way from its bottom to its top. */
  across(up: number, machine: Vec3): Vec3 {
    const loose = this.torn ? 1 : 1 - up, a = this.twist * loose, c = Math.cos(a), s = Math.sin(a);
    const [x, y, z] = [machine[0] * c + machine[2] * s, machine[1] - this.swing * loose, machine[2] * c - machine[0] * s];
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  }

  private bend(h: number, time: number, slot: Vec3, count: number): void {
    const { lean, rate } = this, grab = this.torn ? null : this.grab;
    let aim = 0, bow = 0, reach = 1;
    if (grab) {
      reach = Math.max(20, this.out - grab.s);
      const dx = grab.x - slot[0], dy = Math.max(12, grab.y - slot[1]);
      aim = Math.atan2(dx, dy);
      bow = 2 * Math.sqrt(Math.max(0, 1 - Math.min(1, Math.hypot(dx, dy) / reach))); // slack paper bulges
    }
    this.swingRate += ((aim - this.swing) * (grab ? 240 : 20) - this.swingRate * (grab ? 24 : 2.6)) * h;
    this.swing += this.swingRate * h;
    this.twistRate += (-this.twist * 26 - this.twistRate * 2.8) * h;
    this.twist += this.twistRate * h;

    for (let i = 0; i < count; i++) {
      const s = i * STEP, a = lean[i]!, below = lean[Math.max(0, i - 1)]!;
      const above = i < count - 1 ? lean[i + 1]! : this.torn ? a : 0.1;
      let target = this.rest(s), pull = 16 + s * 0.1;
      if (grab && s >= grab.s) { target = bow * 1.15 * Math.cos(Math.PI * (this.out - s) / reach) + 0.05; pull = 260; }
      if (this.torn) { target = this.rest(s) * 0.7 + 0.34 * Math.sin(this.age * 7.5 + s * 0.013); pull = 60; }
      const breeze = Math.sin(time * 1.1 + s * 0.006) * 0.35;
      rate[i]! += ((target - a) * pull + (below - 2 * a + above) * 900 - rate[i]! * (grab ? 16 : 3.4) + breeze) * h;
      const next = a + rate[i]! * h;
      lean[i] = this.torn || grab ? next : clamp(next, -0.6, 0.85);
    }
  }

  /** Receipt paper comes off a roll, so the free end curls towards you. */
  private rest(s: number): number { return 0.05 + 0.62 * Math.exp(-s / 46) - 0.1 * Math.exp(-((s - 120) ** 2) / 6000); }

  private fall(dt: number): void {
    const v = this.speed, m = this.middle;
    this.age += dt;
    this.twist = 0.5 * Math.sin(this.age * 3.1) * Math.sign(this.spin);
    this.swing += this.spin * dt;
    v[0] += (Math.sin(this.age * 4) * 420 - v[0] * 1.4) * dt;
    v[1] += (1500 - v[1] * 1.5) * dt;
    v[2] *= 1 - dt;
    this.middle = [m[0] + v[0] * dt, m[1] + v[1] * dt, m[2] + v[2] * dt];
  }

  /** From the angles, works out where every point is. */
  private place(slot: Vec3, count: number): void {
    if (this.out < 3) { this.points = []; return; }
    const sin = Math.sin(this.swing), cos = Math.cos(this.swing), points: Point[] = [];
    let [x, y, z] = slot, s = this.out;
    points.push({ x, y, z, s });
    for (let i = Math.ceil(this.out / STEP) - 1; i >= 0; i--) {
      const d = s - i * STEP;
      if (d <= 0.01) continue;
      const a = (this.lean[i]! + this.lean[Math.min(count - 1, i + 1)]!) / 2, down = Math.cos(a) * d;
      x += sin * down;
      y += cos * down;
      z += Math.sin(a) * d;
      s = i * STEP;
      points.push({ x, y, z, s });
    }
    if (this.torn) {
      const m = points[points.length >> 1]!, by = [this.middle[0] - m.x, this.middle[1] - m.y, this.middle[2] - m.z] as const;
      for (const p of points) { p.x += by[0]; p.y += by[1]; p.z += by[2]; }
    }
    this.points = points.reverse();
  }
}
