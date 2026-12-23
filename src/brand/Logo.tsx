/**
 * A fingertip that is also a receipt: the bottom edge is torn off, and the ridges close around a zero.
 * No fingerprint, nothing to pay. The same drawing is in public/icon.svg.
 */
export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 52 62" aria-hidden="true">
        <path d="M0 62V26a26 26 0 0 1 52 0V62L46.800 56 41.600 62 36.400 56 31.200 62 26 56 20.800 62 15.600 56 10.400 62 5.200 56Z" fill="currentColor" />
        <g fill="none" stroke="var(--paper, #fff)" strokeWidth="3.500" strokeLinecap="round">
          <path d="M9.500 46V26.500c0-5.700 2.800-10.400 7-13.400M23 10.300c10.300-1.500 19.500 6 19.500 16.200V46" />
          <rect x="18" y="18.500" width="16" height="28" rx="8" />
        </g>
      </svg>
      Bupkis
    </span>
  );
}
