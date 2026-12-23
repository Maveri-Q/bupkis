import { FINGERPRINT } from "../brand/fingerprint.ts";
import { MONTHS, yearCost } from "../shop/year.ts";

export type Receipt =
  | { kind: "month"; app: string; when: string; rows: [string, string][]; amount: string; line: string; signed: boolean; words: [string, string] }
  | { kind: "year"; app: string; came: boolean[]; price: number }
  | { kind: "study" };

const FONT = "'Instrument Sans'", INK = "#17181c", GREY = "#73767e", BLUE = "#2b3bff";
/** Receipts are laid out 320 wide, then scaled to the paper. */
export const RECEIPT_WIDTH = 320;
const LEFT = 24, RIGHT = 296, SHARPNESS = 3;
const HEIGHT = { month: 432, year: 500, study: 432 };
export const receiptHeight = (r: Receipt) => HEIGHT[r.kind];

type Pen = CanvasRenderingContext2D;
interface Style { size: number; weight?: number; colour?: string; right?: boolean; tight?: number; room?: number }

/** Waits for the font. If it never comes, receipts are drawn in the system's own. */
export async function fontsReady(): Promise<void> {
  const weights = [450, 500, 550, 600].map((w) => document.fonts.load(`${w} 40px ${FONT}`, "Ab$9.,"));
  await Promise.allSettled(weights);
}

function canvas(width: number, height: number): [HTMLCanvasElement, Pen] {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return [c, c.getContext("2d")!];
}
function write(pen: Pen, words: string, x: number, y: number, style: Style): void {
  const { size, weight = 450, colour = INK, right = false, tight = 0.02, room = RIGHT - LEFT + 8 } = style;
  pen.font = `${weight} ${size}px ${FONT}, sans-serif`;
  pen.letterSpacing = `${-size * tight}px`;
  pen.fillStyle = colour;
  pen.textAlign = right ? "right" : "left";
  pen.fillText(words, x, y, room);
}
function dots(pen: Pen, y: number): void {
  pen.save();
  pen.strokeStyle = "#17181c80";
  pen.lineWidth = 1.3;
  pen.lineCap = "round";
  pen.setLineDash([1.5, 4]);
  pen.beginPath();
  pen.moveTo(LEFT + 1, y);
  pen.lineTo(RIGHT - 1, y);
  pen.stroke();
  pen.restore();
}
function print(pen: Pen, x: number, y: number, size: number, colour: string, width: number): void {
  pen.save();
  pen.translate(x, y);
  pen.scale(size / 100, size / 100);
  pen.strokeStyle = colour;
  pen.lineWidth = width;
  pen.lineCap = "round";
  pen.stroke(new Path2D(FINGERPRINT));
  pen.restore();
}
function heading(pen: Pen, left: string, right: string): void {
  write(pen, left, LEFT, 51, { size: 25, weight: 600, tight: 0.04 });
  write(pen, right, RIGHT, 50, { size: 15, colour: GREY, right: true });
}

function drawMonth(pen: Pen, r: Receipt & { kind: "month" }): void {
  heading(pen, r.app, r.when);
  dots(pen, 74);
  r.rows.forEach(([name, value], i) => {
    write(pen, name, LEFT, 104 + i * 27, { size: 15.5, colour: GREY });
    write(pen, value, RIGHT, 104 + i * 27, { size: 15.5, weight: 550, right: true });
  });
  dots(pen, 180);
  write(pen, r.amount, LEFT - 4, 258, { size: 78, weight: 500, tight: 0.065 });
  write(pen, r.line, LEFT, 288, { size: 15.5, colour: GREY });
  if (r.signed) print(pen, 66, 356, 92, BLUE, 4.1);
  else {
    pen.strokeStyle = "#17181c59";
    pen.lineWidth = 1.4;
    pen.setLineDash([4, 5]);
    pen.beginPath();
    pen.roundRect(LEFT, 312, 84, 92, 16); // the empty space where a fingerprint would be
    pen.stroke();
    pen.setLineDash([]);
  }
  r.words.forEach((w, i) => write(pen, w, 126, 353 + i * 20, { size: 15.5, weight: 550 }));
}

function drawYear(pen: Pen, r: Receipt & { kind: "year" }): void {
  const { ordinary, here } = yearCost(r.came, r.price);
  heading(pen, r.app, "One year");
  dots(pen, 68);
  r.came.forEach((came, i) => {
    const y = 94 + i * 24.5;
    write(pen, MONTHS[i]!, LEFT, y, { size: 15, weight: came ? 550 : 450, colour: came ? INK : GREY });
    write(pen, came ? `$${r.price.toFixed(2)}` : "$0", RIGHT, y, { size: 15, weight: came ? 600 : 450, colour: came ? BLUE : GREY, right: true });
  });
  dots(pen, 381);
  write(pen, "An ordinary app", LEFT, 408, { size: 15, colour: GREY });
  write(pen, `$${ordinary}`, RIGHT, 408, { size: 15, colour: GREY, right: true });
  pen.fillRect(267, 402, 30, 1.3); // crossed out
  write(pen, "You pay", LEFT, 466, { size: 15, weight: 550 });
  write(pen, `$${here}`, RIGHT + 2, 472, { size: 62, weight: 500, tight: 0.06, right: true });
}

function drawStudy(pen: Pen): void {
  heading(pen, "Study", "January 2026");
  dots(pen, 74);
  write(pen, "People who started a trial", LEFT, 106, { size: 15.5, weight: 550 });
  const bars = [["It ends by itself", 100, BLUE], ["It renews by itself", 65, INK]] as const;
  bars.forEach(([name, share, colour], i) => {
    const y = 134 + i * 78, width = (RIGHT - LEFT) * share / 100;
    write(pen, name, LEFT, y, { size: 15, colour: GREY });
    pen.fillStyle = colour;
    pen.beginPath();
    pen.roundRect(LEFT, y + 12, width, 36, 10);
    pen.fill();
    write(pen, String(share), LEFT + width - 12, y + 36, { size: 17, weight: 600, colour: "#fff", right: true });
  });
  dots(pen, 290);
  write(pen, "−35%", LEFT - 4, 368, { size: 78, weight: 500, tight: 0.065 });
  write(pen, "Miller, Sahni and Strulov-Shlain", LEFT, 402, { size: 13.5, colour: GREY });
}

export function drawReceipt(r: Receipt): HTMLCanvasElement {
  const [c, pen] = canvas(RECEIPT_WIDTH * SHARPNESS, receiptHeight(r) * SHARPNESS);
  pen.scale(SHARPNESS, SHARPNESS);
  pen.fillStyle = "#fdfdfd";
  pen.fillRect(0, 0, RECEIPT_WIDTH, receiptHeight(r));
  if (r.kind === "month") drawMonth(pen, r);
  else if (r.kind === "year") drawYear(pen, r);
  else drawStudy(pen);
  return c;
}
/** The machine's own small display. */
export function drawScreen(small: string, big: string): HTMLCanvasElement {
  const [c, pen] = canvas(1200, 430);
  write(pen, small, 78, 150, { size: 82, colour: "#a9adb8", room: 1090 });
  write(pen, big, 70, 338, { size: 178, weight: 500, colour: "#fff", tight: 0.05, room: 1090 });
  return c;
}
/** White ridges on nothing, for the pad. */
export function drawPad(): HTMLCanvasElement {
  const [c, pen] = canvas(512, 512);
  print(pen, 256, 262, 470, "#fff", 4.3);
  return c;
}
