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
import { FACES, type Face } from './model.ts';
import type { FontFiles, SystemMeasure, Typesetter } from './typesetter.ts';

const URLS: Record<Face, readonly string[]> = {
  grotesk: [grotesk, groteskExt],
  wide: [wide, wideExt],
  condensed: [condensed, condensedExt],
  serif: [serif, serifExt],
  mono: [mono, monoExt],
  gothic: [gothic, gothicExt],
  caption: [caption, captionExt],
};

/** Fetches the artwork fonts from this site and prepares the typesetter. */
export async function loadTypesetter(): Promise<Typesetter> {
  const faces = Object.keys(URLS) as Face[];
  // The outline engine is a large script, so it loads alongside the fonts.
  const [{ createTypesetter }, files] = await Promise.all([
    import('./typesetter.ts'),
    Promise.all(faces.map((face) => Promise.all(URLS[face].map(fetchFont)))),
  ]);
  const fonts: FontFiles = Object.fromEntries(faces.map((face, i) => [face, files[i]]));
  return createTypesetter(fonts, createSystemMeasure());
}

/** Measures live text with a canvas, so it keeps its natural proportions. */
function createSystemMeasure(): SystemMeasure | undefined {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  return (text, face) => {
    const { fallback, weight } = FACES[face];
    context.font = `${weight} 200px ${fallback}`;
    const measured = context.measureText(text);
    return {
      width: measured.width / 200,
      left: -measured.actualBoundingBoxLeft / 200,
      ascent: Math.max(0, measured.actualBoundingBoxAscent) / 200,
      descent: Math.max(0, measured.actualBoundingBoxDescent) / 200,
    };
  };
}

async function fetchFont(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Font request failed with status ${response.status}.`);
  return response.arrayBuffer();
}
