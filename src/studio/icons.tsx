import { WORDMARK } from './wordmark.ts';

/** One period of a tone, cut out of paper: a half disc above the line and one below. */
export function Mark({ size = 22, label }: { size?: number; label?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label={label ?? 'Soundprint'}
      aria-hidden={!label}
    >
      <path className="mark-up" fill="currentColor" d="M1 16a7.5 10.5 0 0 1 15 0z" />
      <path fill="currentColor" d="M16 16a7.5 10.5 0 0 0 15 0z" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <Mark />
      <svg
        className="wordmark-name"
        viewBox={`0 0 ${WORDMARK.width} ${WORDMARK.height}`}
        role="img"
        aria-label="Soundprint"
      >
        <path fill="currentColor" d={WORDMARK.d} />
      </svg>
    </span>
  );
}
