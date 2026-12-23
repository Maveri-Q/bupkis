/** The fingerprint, as one path centred on 0,0 and about 90 units tall. Pages and receipts share it. */
const round = (n: number) => Math.round(n * 100) / 100;

/** A ridge that bends over the top: part of an oval, from one angle to another (in half turns). */
function ridge(radius: number, from: number, to: number): string {
  const tall = radius * 1.12;
  const at = (turn: number) => `${round(radius * Math.cos(turn * Math.PI))} ${round(tall * Math.sin(turn * Math.PI) - 2)}`;
  return `M${at(from)}A${radius} ${round(tall)} 0 ${to - from > 1 ? 1 : 0} 1 ${at(to)}`;
}

export const FINGERPRINT = [
  ridge(41, 1.12, 1.55), ridge(41, 1.64, 1.93), ridge(33, 0.97, 1.33), ridge(33, 1.42, 2.02),
  ridge(25, 0.93, 1.72), ridge(25, 1.81, 2.06), ridge(17, 1, 2.04), ridge(9, 1, 2),
  "M-41 2Q-40 14-36 22", "M-32 8Q-31 24-24 35", "M-24 10Q-23 30-12 43", "M-17 0Q-17 26-3 46", "M-9 0Q-9 24 6 45",
  "M0-1Q0 20 15 41", "M9 0Q9 16 23 34", "M17 2Q18 13 31 24", "M25 3Q26 9 38 12", "M33 1Q34 2 41 1",
].join("");
