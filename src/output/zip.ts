import { crcOf } from './png.ts';

/**
 * A ZIP archive that only stores: PDF and PNG are packed already. The files
 * stay where the browser keeps them and are read one at a time, so that the
 * archive of a whole album does not have to fit into memory twice.
 */
export interface ZipFile {
  name: string;
  data: Blob;
}

/** Said to a person as it stands. */
export class ZipError extends Error {
  override name = 'ZipError';
}

/** Without the extension of the format for large files, which not everything can open. */
const MOST_FILES = 0xfffe;
const MOST_BYTES = 0xfffffffe;
const LOCAL_HEAD = 30;
const CENTRAL_HEAD = 46;
const END = 22;
/** Version 2.0 of the format, and names in UTF-8. */
const NEEDS = 20;
const UTF8 = 1 << 11;

/** Local time, to two seconds, from 1980 on. */
function stamp(when: Date): readonly [time: number, date: number] {
  const year = Math.min(2107, when.getFullYear());
  if (year < 1980) return [0, (1 << 5) | 1];
  return [
    (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1),
    ((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
  ];
}

export async function zip(
  files: readonly ZipFile[],
  when: Date,
  signal?: AbortSignal,
): Promise<Blob> {
  const names = files.map(({ name }) => new TextEncoder().encode(name));
  const heads = names.reduce(
    (sum, { length }) => sum + LOCAL_HEAD + CENTRAL_HEAD + 2 * length,
    END,
  );
  const size = files.reduce((sum, { data }) => sum + data.size, heads);
  if (files.length > MOST_FILES || size > MOST_BYTES) {
    throw new ZipError('That is too much for one ZIP file. Save fewer sheets at once.');
  }
  if (new Set(files.map(({ name }) => name)).size < files.length) {
    throw new RangeError('Two files have the same name.');
  }
  const [time, date] = stamp(when);
  const parts: BlobPart[] = [];
  const central: BlobPart[] = [];
  let at = 0;
  for (const [i, { data }] of files.entries()) {
    signal?.throwIfAborted();
    const name = names[i] as Uint8Array<ArrayBuffer>;
    const crc = crcOf(new Uint8Array(await data.arrayBuffer()));
    // What both heads say: version, flags, stored, time, checksum, sizes, length of the name.
    const both = (view: DataView, from: number) => {
      view.setUint16(from, NEEDS, true);
      view.setUint16(from + 2, UTF8, true);
      view.setUint16(from + 6, time, true);
      view.setUint16(from + 8, date, true);
      view.setUint32(from + 10, crc, true);
      view.setUint32(from + 14, data.size, true);
      view.setUint32(from + 18, data.size, true);
      view.setUint16(from + 22, name.length, true);
    };
    const local = new DataView(new ArrayBuffer(LOCAL_HEAD));
    local.setUint32(0, 0x04034b50, true);
    both(local, 4);
    const entry = new DataView(new ArrayBuffer(CENTRAL_HEAD));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, NEEDS, true);
    both(entry, 6);
    entry.setUint32(42, at, true);
    parts.push(local.buffer, name, data);
    central.push(entry.buffer, name);
    at += LOCAL_HEAD + name.length + data.size;
  }
  const end = new DataView(new ArrayBuffer(END));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size - at - END, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

/** Bytes that a name may have, so that it can also be unpacked into a deep folder. */
const LONGEST = 80;

/**
 * Names for the files of a series, in the order of its sheets and sorted the
 * same way by any computer: `01-title.pdf`, `02-title.pdf`.
 */
export function numbered(
  slugs: readonly string[],
  extension: string,
  otherwise = 'sheet',
): string[] {
  const places = Math.max(2, String(slugs.length).length);
  const encoder = new TextEncoder();
  return slugs.map((slug, i) => {
    let name = '';
    let bytes = 0;
    for (const { segment } of new Intl.Segmenter().segment(slug)) {
      bytes += encoder.encode(segment).length;
      if (bytes > LONGEST) break;
      name += segment;
    }
    const number = String(i + 1).padStart(places, '0');
    return `${number}-${name.replace(/-+$/, '') || otherwise}.${extension}`;
  });
}
