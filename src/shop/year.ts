export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Someone who came in January and February, forgot, and came back once in September. */
export const EXAMPLE_YEAR: boolean[] = MONTHS.map((_, i) => [0, 1, 8].includes(i));

export const toggleMonth = (came: boolean[], month: number) => came.map((c, i) => (i === month ? !c : c));

export const yearCost = (came: boolean[], price: number) => ({ ordinary: came.length * price, here: came.filter(Boolean).length * price });

const COUNT = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "all twelve"];
export const paidMonths = (came: boolean[]) => COUNT[came.filter(Boolean).length]!;
