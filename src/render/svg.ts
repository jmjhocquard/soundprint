import type { Layer } from '../art/geometry.ts';
import { FACES, num, type Sheet, type SheetInk, type SheetNode } from '../sheet/model.ts';
import { byWidth, markCount, type Pen, traceMark } from './pen.ts';

/** A tenth of a unit is a hundredth of a millimetre on an A3 sheet. */
const short = (value: number) => {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? '0' : String(rounded);
};

/**
 * Writes a standalone SVG: real paths, one group per ink, no images. Layers
 * are named, so an ink can be hidden, recoloured or sent to its own plate.
 */
export function toSvg(
  sheet: Sheet,
  options: { paper: boolean; millimetres?: readonly [number, number] },
): string {
  const { width, height, art } = sheet;
  const [w, h] = options.millimetres
    ? options.millimetres.map((value) => `${num(value)}mm`)
    : [num(width), num(height)];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${num(width)} ${num(height)}" role="img">`,
    `<title>${escapeXml(sheet.title)}</title>`,
    `<desc>${escapeXml(sheet.description)}</desc>`,
    `<defs><clipPath id="frame"><rect x="${num(art.x)}" y="${num(art.y)}" width="${num(art.width)}" height="${num(art.height)}"/></clipPath></defs>`,
    ...(options.paper
      ? [
          `<rect id="paper" width="${num(width)}" height="${num(height)}" fill="${escapeXml(sheet.paper)}"/>`,
        ]
      : []),
    // Clipped ink by ink: a clip on the whole group would shut the paper out of the mixing.
    '<g id="artwork">',
    ...sheet.layers.map((layer, i) => {
      const blend = sheet.blends[layer.ink as SheetInk];
      const style = blend === 'normal' ? '' : ` style="mix-blend-mode:${blend}"`;
      return `<g id="ink-${layer.ink + 1}-${i + 1}" clip-path="url(#frame)"${style}>${layerPaths(layer, escapeXml(sheet.inks[layer.ink as SheetInk]))}</g>`;
    }),
    '</g>',
    `<g id="type">${sheet.nodes.map(node).join('')}</g>`,
    '</svg>',
    '',
  ].join('\n');
}

function layerPaths(layer: Layer, colour: string): string {
  if (layer.kind === 'lines') {
    return [...byWidth(layer)]
      .map(([width, marks]) => `<path d="${pathData(layer, marks)}" stroke-width="${num(width)}"/>`)
      .join('')
      .replace(
        /^/,
        `<g fill="none" stroke="${colour}" stroke-linecap="round" stroke-linejoin="round">`,
      )
      .concat('</g>');
  }
  const marks = Array.from({ length: markCount(layer) }, (_, i) => i);
  const rule = layer.kind === 'shapes' && layer.compound ? ' fill-rule="evenodd"' : '';
  return `<path d="${pathData(layer, marks)}" fill="${colour}"${rule}/>`;
}

function pathData(layer: Layer, marks: readonly number[]): string {
  const parts: string[] = [];
  const pen: Pen = {
    move: (x, y) => parts.push(`M${short(x)} ${short(y)}`),
    line: (x, y) => parts.push(`L${short(x)} ${short(y)}`),
    curve: (cx, cy, x, y) => parts.push(`Q${short(cx)} ${short(cy)} ${short(x)} ${short(y)}`),
    circle: (x, y, radius) => {
      const r = num(radius);
      const across = num(radius * 2);
      parts.push(
        `M${num(x - radius)} ${num(y)}a${r} ${r} 0 1 0 ${across} 0a${r} ${r} 0 1 0 -${across} 0z`,
      );
    },
    close: () => parts.push('Z'),
  };
  for (const mark of marks) traceMark(layer, mark, pen);
  return parts.join('');
}

function node(item: SheetNode): string {
  const fill = `fill="${escapeXml(item.fill)}"`;
  switch (item.kind) {
    case 'path':
      return `<path d="${item.d}" ${fill}/>`;
    case 'rect':
      return `<rect x="${num(item.x)}" y="${num(item.y)}" width="${num(item.width)}" height="${num(item.height)}" ${fill}/>`;
    case 'text': {
      const { fallback, weight } = FACES[item.face];
      return `<text transform="matrix(${item.matrix.map(num).join(' ')})" font-family="${escapeXml(fallback)}" font-weight="${weight}" font-size="${num(item.size)}" textLength="${num(item.width)}" lengthAdjust="spacingAndGlyphs" ${fill}>${escapeXml(item.text)}</text>`;
    }
  }
}

/** Escapes markup and drops characters that XML 1.0 forbids. */
export function escapeXml(text: string): string {
  let safe = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const allowed =
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      code >= 0x10000;
    if (allowed) safe += ENTITIES[char] ?? char;
  }
  return safe;
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
