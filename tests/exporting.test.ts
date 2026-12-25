import { describe, expect, it } from 'vitest';
import { isPlainJpeg, withDensity, withoutProfile } from '../src/output/jpeg.ts';
import { pauses } from '../src/output/pause.ts';
import { toPdf } from '../src/output/pdf.ts';
import type { Raster } from '../src/output/rasters.ts';
import { toSvg } from '../src/output/svg.ts';
import { IDENTITY } from '../src/scene/matrix.ts';
import type { PictureNode, Scene, SceneNode } from '../src/scene/types.ts';
import {
  aboutFile,
  contentsOf,
  type ExportChoice,
  FIRST_CHOICE,
  fileStem,
  longestOf,
  PURPOSES,
  serves,
} from '../src/studio/exporting.ts';
import { FILE_KINDS } from '../src/studio/files.ts';

const picture = (change: Partial<PictureNode> = {}): PictureNode => ({
  ...{ kind: 'picture', id: 'a', name: 'Harbour', matrix: IDENTITY },
  ...{ width: 100, height: 50, asset: 'p', treatment: 'none', hex: '#000000' },
  picture: { x: 0, y: 0, width: 100, height: 50 },
  ...{ alpha: 1, blend: 'normal' },
  ...change,
});
const scene = (nodes: SceneNode[]): Scene => ({
  ...{ title: 'Test', width: 100, height: 50, bleed: 0, ground: null, nodes },
});
const raster = (width: number, height: number): Raster => ({
  ...{ width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) },
});

/** The parts of a JPEG that come before its pixels. */
function jpeg(
  width: number,
  height: number,
  { extra = [], components = 3, jfif = true, start = 0xc0 }: JpegWish = {},
): Uint8Array<ArrayBuffer> {
  const part = (marker: number, data: number[]) => [
    ...[0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff],
    ...data,
  ];
  return Uint8Array.from([
    ...[0xff, 0xd8],
    ...(jfif ? part(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]) : []),
    ...extra.flatMap((marker) => part(marker, [1, 2, 3])),
    ...part(start, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, components, 0, 0]),
    ...part(0xda, [0]),
    ...[9, 9, 9, 0xff, 0xd9],
  ]);
}
interface JpegWish {
  extra?: number[];
  components?: number;
  jfif?: boolean;
  start?: number;
}

describe('a JPEG passed on as it is', () => {
  it('is one that every program shows alike', () => {
    expect(isPlainJpeg(jpeg(300, 200), 300, 200)).toBe(true);
    // Progressive ones too.
    expect(isPlainJpeg(jpeg(300, 200, { start: 0xc2 }), 300, 200)).toBe(true);
    expect(isPlainJpeg(jpeg(300, 200, { jfif: false }), 300, 200)).toBe(true);
  });

  it('is not one that has been turned, has a colour profile or other inks', () => {
    // The last two hold words: IPTC and a comment.
    for (const marker of [0xe1, 0xe2, 0xee, 0xed, 0xfe]) {
      expect(isPlainJpeg(jpeg(300, 200, { extra: [marker] }), 300, 200)).toBe(false);
    }
    expect(isPlainJpeg(jpeg(300, 200, { components: 4 }), 300, 200)).toBe(false);
    expect(isPlainJpeg(jpeg(300, 200, { components: 1 }), 300, 200)).toBe(false);
    expect(isPlainJpeg(jpeg(300, 200, { start: 0xc3 }), 300, 200)).toBe(false);
    expect(isPlainJpeg(jpeg(300, 200), 200, 300)).toBe(false);
  });

  it('is one that a canvas wrote, once its profile is taken out', () => {
    const written = jpeg(300, 200, { extra: [0xe2, 0xe2] });
    expect(withoutProfile(written)).toEqual(jpeg(300, 200));
    expect(withoutProfile(jpeg(300, 200))).toEqual(jpeg(300, 200));
    // Anything else that is wrong with it stays wrong.
    expect(isPlainJpeg(withoutProfile(jpeg(300, 200, { extra: [0xe1] })), 300, 200)).toBe(false);
    expect(withoutProfile(Uint8Array.of(1, 2, 3))).toEqual(Uint8Array.of(1, 2, 3));
  });

  it('is not one with something behind its end', () => {
    const more = Uint8Array.from([...jpeg(300, 200), 80, 75, 3, 4]);
    expect(isPlainJpeg(more, 300, 200)).toBe(false);
  });

  it('is not one that is broken', () => {
    const whole = jpeg(300, 200);
    for (let length = 0; length < whole.length - 6; length++) {
      expect(isPlainJpeg(whole.slice(0, length), 300, 200)).toBe(false);
    }
    expect(isPlainJpeg(new Uint8Array(400), 300, 200)).toBe(false);
  });

  it('goes into an SVG and a PDF without being packed again', async () => {
    const file = jpeg(300, 200);
    const pictures = () => ({ ...raster(300, 200), jpeg: file });
    const how = { ground: false, bleed: false, pictures };
    const svg = await toSvg(scene([picture()]), { ...how, unit: 'mm' });
    expect(svg).toContain(`data:image/jpeg;base64,${Buffer.from(file).toString('base64')}`);
    const pdf = await (await toPdf(scene([picture()]), { ...how, marks: false })).bytes();
    expect(Buffer.from(pdf).includes(Buffer.from(file))).toBe(true);
    expect(Buffer.from(pdf).toString('latin1')).toContain('/Filter /DCTDecode');

    // A picture that is printed another way has other pixels.
    const grey = await toSvg(scene([picture({ treatment: 'grey' })]), { ...how, unit: 'mm' });
    expect(grey).not.toContain('image/jpeg');
    expect(grey).toContain('data:image/png');
  });
});

describe('the density of a JPEG', () => {
  it('is noted, with and without a note that was there', () => {
    for (const jfif of [true, false]) {
      const before = jpeg(300, 200, { jfif });
      const after = withDensity(before, 299.7);
      expect([...after.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe0]);
      // Pixels to the inch, across and down.
      expect([...after.subarray(13, 18)]).toEqual([1, 1, 44, 1, 44]);
      expect(isPlainJpeg(after, 300, 200)).toBe(true);
      expect([...after.subarray(-5)]).toEqual([9, 9, 9, 0xff, 0xd9]);
      expect(after.length).toBe(before.length + (jfif ? 0 : 18));
    }
  });
});

describe('the name of a file', () => {
  it('keeps what a person wrote, as far as every system takes it', () => {
    expect(fileStem('Élégie n° 4, dernière version')).toBe('Élégie n° 4, dernière version');
    expect(fileStem('青い海')).toBe('青い海');
    expect(fileStem('AC/DC: live?')).toBe('AC-DC- live');
    expect(fileStem('  ../../etc/passwd')).toBe('etc-passwd');
    expect(fileStem('a\u202Egnp.exe\u0000')).toBe('agnp.exe');
    expect(fileStem('one\n\ttwo   three')).toBe('one two three');
    expect(fileStem('Side A. ')).toBe('Side A');
  });

  it('is never one that Windows keeps for itself, too long or empty', () => {
    expect(fileStem('CON')).toBe('CON-sheet');
    expect(fileStem('lpt1')).toBe('lpt1-sheet');
    expect(fileStem('console')).toBe('console');
    expect([...fileStem('🎛'.repeat(400))]).toHaveLength(100);
    for (const nothing of ['', '   ', '...', '///', '\u200B']) expect(fileStem(nothing)).toBe('');
  });
});

describe('a purpose', () => {
  const chosen = (id: string): ExportChoice => ({
    ...FIRST_CHOICE,
    ...PURPOSES.find((one) => one.id === id)?.choice,
  });

  it('is known by what it asks for, and by nothing else', () => {
    for (const purpose of PURPOSES) {
      const choice = chosen(purpose.id);
      expect(serves(choice, purpose)).toBe(true);
      expect(PURPOSES.filter((one) => serves(choice, one))).toEqual([purpose]);
    }
    const lab = PURPOSES.find(({ id }) => id === 'lab');
    if (!lab) throw new Error('no photo lab');
    expect(serves({ ...chosen('lab'), marks: false }, lab)).toBe(true);
    expect(serves({ ...chosen('lab'), quality: 60 }, lab)).toBe(false);
  });

  it('asks for a kind that exists, with names of their own', () => {
    for (const { choice } of PURPOSES) expect(FILE_KINDS).toHaveProperty(choice.kind as string);
    expect(new Set(PURPOSES.map(({ name }) => name)).size).toBe(PURPOSES.length);
  });
});

describe('the size of a file', () => {
  const sizes = [100, 200, 300].map((longest) => ({
    ...{ longest, width: longest, height: longest, use: '' },
  }));
  it('is one of the list, or one of its own within what can be drawn', () => {
    expect(longestOf({ size: 1 }, sizes)).toBe(200);
    // Large sheets have fewer sizes to choose from.
    expect(longestOf({ size: 2 }, sizes.slice(0, 2))).toBe(200);
    expect(longestOf({ size: { longest: 1234.4 } }, sizes)).toBe(1234);
    expect(longestOf({ size: { longest: 1 } }, sizes)).toBe(16);
    expect(longestOf({ size: { longest: 1e9 } }, sizes)).toBe(12_000);
  });
});

describe('what a file is made of', () => {
  const texture: SceneNode = {
    ...{ kind: 'texture', id: 't', name: 'Grain', matrix: IDENTITY, width: 10, height: 10 },
    ...{ texture: 'grain', grain: 1, amount: 0.5, seed: 1, hex: '#000000' },
    ...{ alpha: 1, blend: 'normal' },
  };
  const has = (width: number) => () => raster(width, 1);

  it('counts what stays pixels, also inside groups', () => {
    const inside: SceneNode = {
      ...{ kind: 'branch', id: 'g', name: 'Group', alpha: 1, blend: 'normal' },
      ...{ mask: [picture({ treatment: 'silhouette' })], children: [picture(), texture] },
    };
    const found = contentsOf(scene([inside, picture({ treatment: 'halftone' })]), has(4000));
    expect(found).toEqual({ pictures: 2, textures: 1, coarse: null });
    expect(aboutFile('pdf', found, 'mm')).toBe(
      'All of it is drawn as shapes but 2 pictures and 1 texture, which stay pixels.',
    );
    expect(aboutFile('png', found, 'mm')).toBe('');
    const nothing = contentsOf(scene([]), has(1));
    expect(aboutFile('svg', nothing, 'mm')).toContain('the letters too');
  });

  it('names the picture with the fewest pixels to the inch, as large as it is printed', () => {
    // 400 pixels on 100 mm are 102 to the inch, on 50 mm twice as many.
    const nodes = [
      picture({ name: 'Small', matrix: [0.5, 0, 0, 0.5, 0, 0] }),
      picture({ name: 'Turned', matrix: [0, 1, -1, 0, 0, 0] }),
    ];
    const found = contentsOf(scene(nodes), has(400));
    expect(found.coarse).toEqual({ name: 'Turned', dpi: 102 });
    expect(aboutFile('jpeg', found, 'mm')).toContain('“Turned” has only 102 pixels to the inch');
    // On a screen there is no inch.
    expect(aboutFile('png', found, 'px')).toBe('');
  });

  it('leaves out a picture that is not there', () => {
    expect(contentsOf(scene([picture()]), () => undefined).pictures).toBe(0);
  });
});

describe('long work', () => {
  it('ends as soon as it is stopped', async () => {
    const stop = new AbortController();
    const breathe = pauses(stop.signal);
    await breathe();
    stop.abort();
    await expect(breathe()).rejects.toThrow();
    const how = { ground: false, bleed: false, pictures: () => raster(10, 10) };
    const { signal } = stop;
    await expect(toSvg(scene([picture()]), { ...how, unit: 'mm', signal })).rejects.toThrow();
    await expect(toPdf(scene([picture()]), { ...how, marks: false, signal })).rejects.toThrow();
  });

  it('lets others have a turn', async () => {
    const breathe = pauses();
    const from = performance.now();
    while (performance.now() - from < 45);
    let turned = false;
    setImmediate(() => {
      turned = true;
    });
    await breathe();
    await breathe();
    expect(turned).toBe(true);
  });
});
