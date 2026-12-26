import { type Triple, toHex } from '../doc/colour.ts';

/** Colours of an Adobe Swatch Exchange file. */
export interface SwatchGroup {
  name: string;
  colours: string[];
}

const GROUP = 0xc001;
const GROUP_END = 0xc002;
const COLOUR = 0x0001;
const MOST = 2000;

const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** CIE Lab as Adobe writes it, for the light of a print shop (D50), as the screen shows it. */
function fromLab([L, a, b]: Triple): Triple {
  const y = (L * 100 + 16) / 116;
  const back = (t: number) => (t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29));
  const [X, Y, Z] = [0.9642 * back(y + a / 500), back(y), 0.8251 * back(y - b / 200)];
  return [
    gamma(3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z),
    gamma(-0.9787684 * X + 1.9161415 * Y + 0.033454 * Z),
    gamma(0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z),
  ];
}

/** Inks of a printer have no colour of their own without a profile, so these are only near. */
const fromCmyk = ([c, m, y, k]: readonly [number, number, number, number]): Triple => [
  (1 - c) * (1 - k),
  (1 - m) * (1 - k),
  (1 - y) * (1 - k),
];

/**
 * Reads swatches by group; those outside a group come first, under no name.
 * Null when the bytes are no such file. One that was cut off gives what it has.
 */
export function readSwatches(bytes: ArrayBuffer): SwatchGroup[] | null {
  const view = new DataView(bytes);
  if (view.byteLength < 12 || view.getUint32(0) !== 0x41534546) return null;
  const loose: SwatchGroup = { name: '', colours: [] };
  const groups = [loose];
  let group = loose;
  let at = 12;
  const text = (from: number, end: number) => {
    const units = Math.min(view.getUint16(from), Math.floor((end - from - 2) / 2));
    let name = '';
    for (let i = 0; i < units; i++) name += String.fromCharCode(view.getUint16(from + 2 + i * 2));
    return { name: name.replace(/\0+$/, ''), next: from + 2 + units * 2 };
  };
  try {
    for (let count = view.getUint32(8), n = 0; n < Math.min(count, MOST); n++) {
      const type = view.getUint16(at);
      const from = at + 6;
      const end = Math.min(view.byteLength, from + view.getUint32(at + 2));
      at = end;
      if (type === GROUP) {
        group = { name: text(from, end).name, colours: [] };
        groups.push(group);
      } else if (type === GROUP_END) group = loose;
      else if (type === COLOUR) {
        const { next } = text(from, end);
        const model = String.fromCharCode(...new Uint8Array(bytes, next, 4)).trim();
        const value = (i: number) => {
          const read = view.getFloat32(next + 4 + i * 4);
          return Number.isFinite(read) ? read : 0;
        };
        if (model === 'RGB') group.colours.push(toHex([value(0), value(1), value(2)]));
        else if (model === 'CMYK') {
          group.colours.push(toHex(fromCmyk([value(0), value(1), value(2), value(3)])));
        } else if (/^lab$/i.test(model)) {
          group.colours.push(toHex(fromLab([value(0), value(1), value(2)])));
        } else if (/^gray$/i.test(model)) {
          group.colours.push(toHex([value(0), value(0), value(0)]));
        }
      }
    }
  } catch (error) {
    // It ends before it says it does.
    if (!(error instanceof RangeError)) throw error;
  }
  return groups.filter(({ colours }) => colours.length > 0);
}
