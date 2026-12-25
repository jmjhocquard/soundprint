import { WORDMARK } from './wordmark.ts';

/** A disc printed over a sheet. Where they overlap, the ink knocks out. */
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
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M2 10h20v20H2zM30 11a9.5 9.5 0 1 1-19 0a9.5 9.5 0 1 1 19 0z"
      />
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
