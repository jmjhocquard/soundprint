import condensed from '@fontsource/big-shoulders-display/files/big-shoulders-display-latin-800-normal.woff?url';
import condensedExt from '@fontsource/big-shoulders-display/files/big-shoulders-display-latin-ext-800-normal.woff?url';
import caption from '@fontsource/fragment-mono/files/fragment-mono-latin-400-normal.woff?url';
import captionExt from '@fontsource/fragment-mono/files/fragment-mono-latin-ext-400-normal.woff?url';
import serif from '@fontsource/gloock/files/gloock-latin-400-normal.woff?url';
import serifExt from '@fontsource/gloock/files/gloock-latin-ext-400-normal.woff?url';
import gothic from '@fontsource/grenze-gotisch/files/grenze-gotisch-latin-700-normal.woff?url';
import gothicExt from '@fontsource/grenze-gotisch/files/grenze-gotisch-latin-ext-700-normal.woff?url';
import mono from '@fontsource/martian-mono/files/martian-mono-latin-300-normal.woff?url';
import monoExt from '@fontsource/martian-mono/files/martian-mono-latin-ext-300-normal.woff?url';
import grotesk from '@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-900-normal.woff?url';
import groteskExt from '@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-ext-900-normal.woff?url';
import wide from '@fontsource/unbounded/files/unbounded-latin-700-normal.woff?url';
import wideExt from '@fontsource/unbounded/files/unbounded-latin-ext-700-normal.woff?url';
import type { FontFamily } from './library.ts';

/** The typefaces of 1.x, each in the one weight it was used in. */
export const CLASSIC_FAMILIES: readonly [FontFamily, ...FontFamily[]] = [
  {
    ...{ id: 'schibsted-grotesk', name: 'Schibsted Grotesk', cap: 0.7 },
    faces: [{ weight: 900, files: [grotesk, groteskExt] }],
  },
  {
    ...{ id: 'unbounded', name: 'Unbounded', cap: 0.75 },
    faces: [{ weight: 700, files: [wide, wideExt] }],
  },
  {
    ...{ id: 'big-shoulders-display', name: 'Big Shoulders Display', cap: 0.8 },
    faces: [{ weight: 800, files: [condensed, condensedExt] }],
  },
  {
    // Its kerning runs these letters into the dots that follow.
    ...{ id: 'gloock', name: 'Gloock', cap: 0.75, loose: /[FTVWY][ij\u00ec-\u00ef]/ },
    faces: [{ weight: 400, files: [serif, serifExt] }],
  },
  {
    ...{ id: 'martian-mono', name: 'Martian Mono', cap: 0.8 },
    faces: [{ weight: 300, files: [mono, monoExt] }],
  },
  {
    ...{ id: 'grenze-gotisch', name: 'Grenze Gotisch', cap: 0.6 },
    faces: [{ weight: 700, files: [gothic, gothicExt] }],
  },
  {
    ...{ id: 'fragment-mono', name: 'Fragment Mono', cap: 0.7 },
    faces: [{ weight: 400, files: [caption, captionExt] }],
  },
];
