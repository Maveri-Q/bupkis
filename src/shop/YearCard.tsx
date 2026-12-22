import { useState } from "react";
import { MONTHS, toggleMonth, yearCost, type Year } from "./year.ts";

const EXAMPLE_PRICE = 9;
/** Came in January and February, forgot, and came back once in September. */
const EXAMPLE: Year = { came: MONTHS.map((_, i) => [0, 1, 8].includes(i)), tried: 2 };

/** The idea in one picture: tap a month, and see whether the seller can charge for it. */
export function YearCard() {
  const [year, setYear] = useState(EXAMPLE);
  const { ordinary, here } = yearCost(year, EXAMPLE_PRICE);
  const tried = year.tried === null ? null : MONTHS[year.tried]!;
  return (
    <section className="year" aria-label="Example: one year of a $9 a month app">
      <p className="title">One year of a $9 a month app</p>
      <ol>
        {MONTHS.map((name, i) => {
          const came = year.came[i]!, refused = i === year.tried;
          return (
            <li key={name}>
              <button className={came ? "came" : "away"} aria-pressed={came} onClick={() => setYear(toggleMonth(year, i))}
                aria-label={`${name}: ${came ? "came, $9" : "stayed away, $0"}`}>
                <span className="name">{name.slice(0, 3)}</span>
                {came && <span className="stamp">Came</span>}
                {refused && <span className="stamp no">Refused</span>}
                <span className="cost">{came ? `$${EXAMPLE_PRICE}` : "$0"}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="attempt" aria-live="polite">
        {tried ? <>The seller tried to charge for {tried}. <b>Refused: nobody signed in.</b></> : <>You came every month, so you pay for every month.</>}
      </p>
      <dl>
        <div><dt>Ordinary subscription</dt><dd>${ordinary}</dd></div>
        <div className="ours"><dt>With Bupkis</dt><dd>${here}</dd></div>
      </dl>
      <p className="tip">Tap any month to add or remove a sign-in.</p>
    </section>
  );
}
