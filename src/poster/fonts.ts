import barlow from '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff?url';
import barlowExt from '@fontsource/barlow-condensed/files/barlow-condensed-latin-ext-700-normal.woff?url';
import plex from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff?url';
import plexExt from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-ext-500-normal.woff?url';
import type { Typesetter } from './typesetter.ts';

/** Fetches the poster fonts from this site and prepares the typesetter. */
export async function loadTypesetter(): Promise<Typesetter> {
  // The outline engine is the largest script, so it loads alongside the fonts.
  const [{ createTypesetter }, [display, displayExt, mono, monoExt]] = await Promise.all([
    import('./typesetter.ts'),
    Promise.all([barlow, barlowExt, plex, plexExt].map(fetchFont)),
  ]);
  if (!display || !displayExt || !mono || !monoExt) throw new Error('A poster font is missing.');
  return createTypesetter({ display: [display, displayExt], mono: [mono, monoExt] });
}

async function fetchFont(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Font request failed with status ${response.status}.`);
  return response.arrayBuffer();
}
