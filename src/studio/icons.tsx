import type { FamilyId } from '../art/families.ts';
import type { TemplateId } from '../sheet/options.ts';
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

const DOTS = [0, 1, 2, 3].flatMap((row) =>
  [0, 1, 2, 3].map((column) => ({
    x: 4 + column * 5.33,
    y: 4 + row * 5.33,
    r: 0.7 + 1.7 * Math.exp(-((column - 1.8) ** 2 + (row - 2.2) ** 2) / 2.2),
  })),
);

const GLYPHS: Partial<Record<FamilyId, React.ReactNode>> = {
  strata: (
    <path d="M2 7h5c2 0 2-4 4-4s2 4 4 4h7M2 12h3c2 0 2-4 4-4s2 4 5 4h8M2 17h7c2 0 2-5 4-5s2 5 4 5h5M2 22h20" />
  ),
  orbit: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="1.5" />
      <path d="M12 5a7 7 0 1 1-6.6 4.7M12 8.5a3.8 3.8 0 0 1 0 7.5" />
    </>
  ),
  raster: (
    <g fill="currentColor" stroke="none">
      {DOTS.map(({ x, y, r }) => (
        <circle key={`${x} ${y}`} cx={x} cy={y} r={r} />
      ))}
    </g>
  ),
  field: (
    <path d="M2 4c6 0 7 2 10 2s5-2 10-2M2 9c4 0 5-1 7-.5 4 1 6 .5 13 .5M2 20c6 0 7-2 10-2s5 2 10 2M2 15c4 0 5 1 7 .5 4-1 6-.5 13-.5M9.5 12a2.5 1.4 0 1 0 5 0a2.5 1.4 0 1 0-5 0" />
  ),
  score: (
    <path d="M2 17h20M3 17a7 7 0 0 1 14 0M7 17a3 3 0 0 1 6 0M13 17a4 4 0 0 1 8 0M10 17a2.5 2.5 0 0 0 5 0" />
  ),
  phase: (
    <path d="M12 12C7 4 2 6 3 12s6 7 9 0 8-6 9 0-4 8-9 0M12 12c-6-6 0-11 4-9s1 7-4 9-10 7-6 9 9-4 6-9" />
  ),
};

export function FamilyGlyph({ id }: { id: FamilyId }) {
  return (
    <svg
      className="glyph"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {GLYPHS[id]}
    </svg>
  );
}

/** Artwork areas are hatched, words are solid. Drawn on a 20 by 25 sheet. */
const PLANS: Record<
  TemplateId,
  { art: readonly [number, number, number, number]; words: (readonly number[])[] }
> = {
  plate: { art: [2, 2, 16, 15], words: [[2, 19, 14, 4]] },
  masthead: { art: [0, 8, 20, 17], words: [[2, 2, 16, 4]] },
  spine: { art: [5, 0, 15, 25], words: [[1.5, 6, 2.2, 17]] },
  sleeve: { art: [5, 5, 13, 13], words: [[2, 20, 9, 3]] },
  label: { art: [0, 0, 20, 25], words: [[2, 17, 10, 6]] },
  index: {
    art: [2, 2, 16, 14],
    words: [
      [2, 18, 8, 4],
      [12, 18, 6, 1],
      [12, 20, 6, 1],
      [12, 22, 6, 1],
    ],
  },
  bare: { art: [0, 0, 20, 25], words: [] },
};

export function TemplatePlan({ id }: { id: TemplateId }) {
  const { art, words } = PLANS[id];
  const [x, y, width, height] = art;
  return (
    <svg className="plan" viewBox="-0.5 -0.5 21 26" aria-hidden="true">
      <rect className="plan-sheet" width="20" height="25" />
      <rect className="plan-art" x={x} y={y} width={width} height={height} />
      {words.map(([wx, wy, ww, wh]) => (
        <rect key={`${wx} ${wy}`} className="plan-words" x={wx} y={wy} width={ww} height={wh} />
      ))}
    </svg>
  );
}
