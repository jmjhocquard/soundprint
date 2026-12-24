import type { Layer } from '../art/geometry.ts';
import type { Blend, Sheet, SheetInk, SheetNode } from '../sheet/model.ts';
import { byWidth, markCount, needsPlate, type Pen, traceMark } from './pen.ts';

/** Distance of the handles that make four curves read as a circle. */
const KAPPA = 0.5522847498;
const POINTS_PER_MM = 72 / 25.4;

export class LiveTextError extends Error {
  override name = 'LiveTextError';
}

/**
 * Writes a one-page vector PDF at a real sheet size. Everything in it is a
 * path, so there are no fonts to embed. Text that needed a system font cannot
 * go in, and is refused rather than dropped.
 */
export async function toPdf(
  sheet: Sheet,
  options: { paper: boolean; millimetres: readonly [number, number] },
): Promise<Blob> {
  if (sheet.nodes.some((node) => node.kind === 'text')) {
    throw new LiveTextError('Some characters have no outlines.');
  }
  const width = options.millimetres[0] * POINTS_PER_MM;
  const height = options.millimetres[1] * POINTS_PER_MM;
  const { page, plates } = pageContent(sheet, options.paper, width, height);
  const content = await deflate(page);
  const states = [...new Set(sheet.blends)].map(
    (blend) => `/${MODES[blend]} << /Type /ExtGState /BM /${MODES[blend]} >>`,
  );
  const names = plates.map((_, i) => `/Plate${i} ${FIRST_PLATE + i} 0 R`);
  const objects: (string | Uint8Array)[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fixed(width)} ${fixed(height)}] /Contents 4 0 R /Resources << /ExtGState << ${states.join(' ')} >> /XObject << ${names.join(' ')} >> >> /Group << /S /Transparency /CS /DeviceRGB >> >>`,
    ],
    [`<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`, content, '\nendstream'],
    [
      `<< /Title ${pdfText(sheet.title)} /Subject ${pdfText(sheet.description)} /Creator (Soundprint) >>`,
    ],
  ];

  const { art } = sheet;
  const frame = [art.x, art.y, art.x + art.width, art.y + art.height].map(fixed).join(' ');
  for (const plate of plates) {
    const data = await deflate(plate);
    objects.push([
      `<< /Type /XObject /Subtype /Form /BBox [${frame}] /Group << /S /Transparency /I true >> /Resources << >> /Length ${data.length} /Filter /FlateDecode >>\nstream\n`,
      data,
      '\nendstream',
    ]);
  }

  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  let length = 0;
  const write = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    parts.push(bytes);
    length += bytes.length;
  };
  write('%PDF-1.4\n');
  // Four high bytes tell older tools that this file is binary.
  write(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const offsets: number[] = [];
  objects.forEach((content, i) => {
    offsets.push(length);
    write(`${i + 1} 0 obj\n`);
    for (const part of content) write(part);
    write('\nendobj\n');
  });
  const table = length;
  write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) write(`${String(offset).padStart(10, '0')} 00000 n \n`);
  write(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${table}\n%%EOF\n`,
  );
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

const MODES: Record<Blend, string> = { normal: 'Normal', multiply: 'Multiply', screen: 'Screen' };
/** Object number after the catalog, the page tree, the page, its content and the document's details. */
const FIRST_PLATE = 6;

/** The page as PDF drawing operators, and the inks it has to put together on their own first. */
export function pageContent(
  sheet: Sheet,
  paper: boolean,
  width: number,
  height: number,
): { page: string; plates: string[] } {
  const { art } = sheet;
  const out: string[] = [];
  const plates: string[] = [];
  // PDF counts up from the bottom left, the sheet counts down from the top left.
  out.push(
    'q',
    `${precise(width / sheet.width)} 0 0 ${precise(-height / sheet.height)} 0 ${fixed(height)} cm`,
  );
  if (paper)
    out.push(`${colour(sheet.paper)} rg`, `0 0 ${fixed(sheet.width)} ${fixed(sheet.height)} re f`);
  out.push(
    'q',
    `${fixed(art.x)} ${fixed(art.y)} ${fixed(art.width)} ${fixed(art.height)} re W n`,
    '1 J 1 j',
  );
  for (const layer of sheet.layers) {
    const [ink, blend] = [
      colour(sheet.inks[layer.ink as SheetInk]),
      sheet.blends[layer.ink as SheetInk],
    ];
    out.push(`/${MODES[blend]} gs`);
    if (needsPlate(layer, blend)) {
      out.push(`/Plate${plates.length} Do`);
      const plate = ['1 J 1 j'];
      drawLayer(plate, layer, ink);
      plates.push(plate.join('\n'));
    } else drawLayer(out, layer, ink);
  }
  out.push('Q');
  for (const node of sheet.nodes) drawNode(out, node);
  out.push('Q');
  return { page: out.join('\n'), plates };
}

function drawLayer(out: string[], layer: Layer, ink: string): void {
  const pen = pdfPen(out);
  if (layer.kind === 'lines') {
    out.push(`${ink} RG`);
    for (const [width, marks] of byWidth(layer)) {
      out.push(`${fixed(width)} w`);
      for (const mark of marks) traceMark(layer, mark, pen);
      out.push('S');
    }
    return;
  }
  if (markCount(layer) === 0) return;
  out.push(`${ink} rg`);
  for (let i = 0; i < markCount(layer); i++) traceMark(layer, i, pen);
  out.push(layer.kind === 'shapes' && layer.compound ? 'f*' : 'f');
}

function drawNode(out: string[], node: SheetNode): void {
  out.push(`${colour(node.fill)} rg`);
  if (node.kind === 'rect') {
    out.push(`${fixed(node.x)} ${fixed(node.y)} ${fixed(node.width)} ${fixed(node.height)} re f`);
    return;
  }
  if (node.kind !== 'path') return;
  const pen = pdfPen(out);
  for (const [, command, rest] of node.d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const n = (rest ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number) as number[];
    const [a, b, c, d, e, f] = n as [number, number, number, number, number, number];
    if (command === 'M') pen.move(a, b);
    else if (command === 'L') pen.line(a, b);
    else if (command === 'Q') pen.curve(a, b, c, d);
    else if (command === 'C') pen.cubic(a, b, c, d, e, f);
    else pen.close();
  }
  out.push('f');
}

function pdfPen(
  out: string[],
): Pen & { cubic(...n: [number, number, number, number, number, number]): void } {
  let x = 0;
  let y = 0;
  const cubic = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    out.push(`${fixed(a)} ${fixed(b)} ${fixed(c)} ${fixed(d)} ${fixed(e)} ${fixed(f)} c`);
    [x, y] = [e, f];
  };
  const move = (a: number, b: number) => {
    out.push(`${fixed(a)} ${fixed(b)} m`);
    [x, y] = [a, b];
  };
  return {
    move,
    line: (a, b) => {
      out.push(`${fixed(a)} ${fixed(b)} l`);
      [x, y] = [a, b];
    },
    // PDF has no quadratic curves. This cubic is the same curve exactly.
    curve: (cx, cy, a, b) =>
      cubic(
        x + ((cx - x) * 2) / 3,
        y + ((cy - y) * 2) / 3,
        a + ((cx - a) * 2) / 3,
        b + ((cy - b) * 2) / 3,
        a,
        b,
      ),
    circle: (cx, cy, r) => {
      const k = r * KAPPA;
      move(cx + r, cy);
      cubic(cx + r, cy + k, cx + k, cy + r, cx, cy + r);
      cubic(cx - k, cy + r, cx - r, cy + k, cx - r, cy);
      cubic(cx - r, cy - k, cx - k, cy - r, cx, cy - r);
      cubic(cx + k, cy - r, cx + r, cy - k, cx + r, cy);
      out.push('h');
    },
    close: () => out.push('h'),
    cubic,
  };
}

function colour(hex: string): string {
  return [1, 3, 5].map((at) => precise(Number.parseInt(hex.slice(at, at + 2), 16) / 255)).join(' ');
}

/** PDF does not allow exponents, so small numbers need fixed notation. */
const trim = (text: string) => text.replace(/\.?0+$/, '') || '0';
const fixed = (value: number) => {
  const text = trim(value.toFixed(2));
  return text === '-0' ? '0' : text;
};
const precise = (value: number) => trim(value.toFixed(6));

/** UTF-16 with a byte order mark, as hexadecimal. Safe for any title. */
function pdfText(text: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex.toUpperCase()}>`;
}

async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
