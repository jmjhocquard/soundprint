import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crcOf } from '../src/output/png.ts';
import { numbered, ZipError, zip } from '../src/output/zip.ts';
import { slugOf } from '../src/studio/messages.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const when = new Date(2026, 11, 25, 13, 37, 42);

/** Python reads the archive, so that a mistake of ours is not made twice. */
const READ = `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    print(json.dumps({
        "bad": z.testzip(),
        "files": [{"name": i.filename, "size": i.file_size, "time": list(i.date_time),
                   "method": i.compress_type, "text": z.read(i).decode("latin-1")[:40]} for i in z.infolist()],
    }))
`;

async function readBack(archive: Blob) {
  const folder = mkdtempSync(join(tmpdir(), 'soundprint-zip-'));
  try {
    const path = join(folder, 'series.zip');
    writeFileSync(path, new Uint8Array(await archive.arrayBuffer()));
    return JSON.parse(execFileSync('python3', ['-I', '-c', READ, path], { encoding: 'utf8' }));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

describe('the checksum', () => {
  it('is the usual one, in one go or in parts', () => {
    expect(crcOf(bytes('123456789'))).toBe(0xcbf43926);
    expect(crcOf(bytes('6789'), crcOf(bytes('12345')))).toBe(0xcbf43926);
    expect(crcOf(new Uint8Array())).toBe(0);
  });
});

describe('a ZIP archive', () => {
  it('is read by another program, with every name, size and byte', async () => {
    const names = ['01-Élégie.pdf', '02-夜の海.pdf', '03-empty.pdf', '04-ß🎵.png'];
    const contents = ['%PDF one', '%PDF two and more', '', 'x'.repeat(100_000)];
    const files = names.map((name, i) => ({ name, data: new Blob([contents[i] as string]) }));
    const read = await readBack(await zip(files, when));
    expect(read).toEqual({
      bad: null,
      files: names.map((name, i) => ({
        name,
        size: contents[i]?.length,
        time: [2026, 12, 25, 13, 37, 42],
        method: 0,
        text: contents[i]?.slice(0, 40),
      })),
    });
  });

  it('may be empty, and keeps to the years of the format', async () => {
    expect(await readBack(await zip([], when))).toEqual({ bad: null, files: [] });
    const old = await zip([{ name: 'a', data: new Blob(['a']) }], new Date(1970, 5, 5));
    expect((await readBack(old)).files[0].time).toEqual([1980, 1, 1, 0, 0, 0]);
  });

  it('refuses what the format cannot hold, before reading any of it', async () => {
    const huge = { size: 2 ** 31 } as Blob;
    const two = [
      { name: 'a', data: huge },
      { name: 'b', data: huge },
    ];
    await expect(zip(two, when)).rejects.toThrow(ZipError);
    const many = Array.from({ length: 65_535 }, (_, i) => ({ name: `${i}`, data: new Blob() }));
    await expect(zip(many, when)).rejects.toThrow(ZipError);
    const same = [
      { name: 'a', data: new Blob() },
      { name: 'a', data: new Blob() },
    ];
    await expect(zip(same, when)).rejects.toThrow(RangeError);
  });

  it('stops when it is told to', async () => {
    const files = [{ name: 'a', data: new Blob(['a']) }];
    await expect(zip(files, when, AbortSignal.abort())).rejects.toThrow();
  });
});

describe('the names in it', () => {
  it('are numbered, so that they sort as the sheets do', () => {
    expect(numbered(['ballast', '', 'ballast'], 'pdf')).toEqual([
      '01-ballast.pdf',
      '02-sheet.pdf',
      '03-ballast.pdf',
    ]);
    const many = numbered(Array(120).fill('x'), 'png');
    expect([many[0], many[119]]).toEqual(['001-x.png', '120-x.png']);
    expect([...many].sort()).toEqual(many);
  });

  it('are cut at a whole character', () => {
    const [accents, family] = numbered([slugOf('夜'.repeat(60)), '👩‍👩‍👧'.repeat(20)], 'pdf') as [
      string,
      string,
    ];
    expect(accents).toBe(`01-${'夜'.repeat(26)}.pdf`);
    expect(family).toBe(`02-${'👩‍👩‍👧'.repeat(4)}.pdf`);
    expect(numbered([`${'a'.repeat(79)}-b`], 'pdf')).toEqual([`01-${'a'.repeat(79)}.pdf`]);
  });
});
