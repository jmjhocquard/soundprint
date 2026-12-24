import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTypesetter, type SystemMeasure } from '../../src/poster/typesetter.ts';

function font(file: string): ArrayBuffer {
  const path = fileURLToPath(new URL(`../../node_modules/@fontsource/${file}`, import.meta.url));
  const bytes = readFileSync(path);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function loadTypesetter(measure?: SystemMeasure) {
  const barlow = 'barlow-condensed/files/barlow-condensed';
  const plex = 'ibm-plex-mono/files/ibm-plex-mono';
  return createTypesetter(
    {
      display: [
        font(`${barlow}-latin-700-normal.woff`),
        font(`${barlow}-latin-ext-700-normal.woff`),
      ],
      mono: [font(`${plex}-latin-500-normal.woff`), font(`${plex}-latin-ext-500-normal.woff`)],
    },
    measure,
  );
}
