import { type Composition, FALLBACK_FONTS, num, type PosterNode } from '../poster/model.ts';

/** Serialises a composition as a standalone SVG document. */
export function toSvg(poster: Composition): string {
  const { width, height } = poster;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width)} ${num(height)}" role="img">`,
    `<title>${escapeXml(poster.title)}</title>`,
    `<desc>${escapeXml(poster.description)}</desc>`,
    `<rect width="${num(width)}" height="${num(height)}" fill="${escapeXml(poster.background)}"/>`,
    ...poster.nodes.map(node),
    '</svg>',
    '',
  ].join('\n');
}

function node(item: PosterNode): string {
  const fill = `fill="${escapeXml(item.fill)}"`;
  switch (item.kind) {
    case 'path':
      return `<path d="${item.d}" ${fill}/>`;
    case 'rect':
      return `<rect x="${num(item.x)}" y="${num(item.y)}" width="${num(item.width)}" height="${num(item.height)}" ${fill}/>`;
    case 'text': {
      const { family, weight } = FALLBACK_FONTS[item.face];
      return `<text transform="matrix(${item.matrix.map(num).join(' ')})" font-family="${escapeXml(family)}" font-weight="${weight}" font-size="${num(item.size)}" textLength="${num(item.width)}" lengthAdjust="spacingAndGlyphs" ${fill}>${escapeXml(item.text)}</text>`;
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
