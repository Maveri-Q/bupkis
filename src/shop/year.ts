export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** `tried` is the month the seller is shown failing to charge, or null when there is none. */
export interface Year { came: boolean[]; tried: number | null }

/** Adds or removes a visit. The seller then tries the month just emptied, or the first empty one left. */
export function toggleMonth({ came, tried }: Year, month: number): Year {
  const next = came.map((c, i) => (i === month ? !c : c));
  if (!next[month]) return { came: next, tried: month };
  if (tried !== month) return { came: next, tried };
  const empty = next.indexOf(false);
  return { came: next, tried: empty < 0 ? null : empty };
}

export const yearCost = ({ came }: Year, price: number) => ({ ordinary: came.length * price, here: came.filter(Boolean).length * price });
