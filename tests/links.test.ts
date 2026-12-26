import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fromClassic } from '../src/doc/classic.ts';
import type { Doc, TextObject } from '../src/doc/types.ts';
import { newImage } from '../src/editor/make.ts';
import { PRESETS } from '../src/editor/presets.ts';
import { addSounds } from '../src/editor/series.ts';
import { insert } from '../src/editor/tree.ts';
import { linkTo, readLink, sameInLink } from '../src/studio/links.ts';
import { openingDoc } from '../src/studio/start.ts';
import { PRESETS as FIRST } from '../src/v1/presets.ts';
import { openingSettings } from '../src/v1/settings.ts';
import { applyVariation, encodeSettings } from './support/v1/settings.ts';

const pack = (text: string) => `#d=${deflateRawSync(text).toString('base64url')}`;
const docOf = async (hash: string | null): Promise<Doc> => {
  const link = await readLink(hash ?? '');
  if (link === null || typeof link === 'string') throw new Error(`No sheet: ${link}`);
  return link.doc;
};

describe('a link', () => {
  it('holds the whole sheet, for every preset', async () => {
    for (const { name, apply } of PRESETS) {
      const doc = { ...apply(openingDoc()), name: 'Été & 夜' };
      const link = await linkTo(doc);
      expect(link, name).toMatchObject({ without: [] });
      expect(link.hash, name).toMatch(/^#d=[\w-]+$/);
      // Short enough for the programs it is sent with.
      expect(link.hash?.length, name).toBeLessThan(8000);
      expect(await docOf(link.hash), name).toEqual(doc);
    }
  });

  it('says what stays behind', async () => {
    const doc = openingDoc();
    const picture = newImage(doc, 'p-1234', { width: 10, height: 10 });
    const mine = { ...insert(doc, [picture]), sound: { id: 'f-1234', name: 'Mine' } };
    expect(await linkTo(mine)).toMatchObject({ without: ['pictures', 'sound'] });
    const [title] = doc.objects.filter((one): one is TextObject => one.kind === 'text');
    if (!title) throw new Error('There are no words.');
    const own = { ...title, style: { ...title.style, font: 'local:mine' } };
    const lettered = addSounds({ ...doc, objects: [own] }, [{ id: 'ballast', name: 'Ballast' }]);
    expect(await linkTo(lettered)).toMatchObject({ without: ['fonts', 'series'] });
  });

  it('is not made when it would be cut short on its way', async () => {
    // Letters that do not repeat cannot be packed.
    const noise = Array.from({ length: 30_000 }, (_, i) =>
      String.fromCharCode(0x4e00 + ((i * 7919) % 20_000)),
    ).join('');
    const doc = openingDoc();
    const long = Array.from({ length: 4 }, (_, i) => noise.slice(i * 7000, (i + 1) * 7000));
    const objects = doc.objects.map((object, i) =>
      object.kind === 'text' ? { ...object, text: long[i % 4] as string } : object,
    );
    expect(await linkTo({ ...doc, objects })).toEqual({ hash: null });
  });
});

describe('a link of version 1', () => {
  it('opens as the same sheet, with the sound that came first', async () => {
    for (const { id } of FIRST) {
      const words = { title: 'Nuit – 夜', artist: 'Ångström', note: '14 March' };
      const settings = applyVariation(openingSettings(words, id), 42);
      const doc = await docOf(`#s=${encodeSettings(settings)}`);
      const sound = { id: 'ballast', name: 'Ballast' };
      expect(doc).toEqual({ ...fromClassic(settings, sound), name: 'Nuit – 夜' });
    }
  });
});

describe('a link that is no good', () => {
  it('is refused, and other addresses are left alone', async () => {
    for (const other of ['', '#', '#main', '#x=1']) expect(await readLink(other)).toBeNull();
    const { hash } = await linkTo(openingDoc());
    const bad = [
      ...['#s=', '#s=broken', '#d=', '#d=!!!', '#d=AAAA', `${hash}AAAA`.slice(0, 400)],
      ...[pack('null'), pack('[]'), pack('{"version":'), pack('{"version":1,"objects":{}}')],
    ];
    for (const one of bad) expect(await readLink(one), one.slice(0, 40)).toBe('broken');
  });

  it('cannot fill up the memory', async () => {
    // A thousand times as large once it is unpacked.
    const bomb = pack(`"${'a'.repeat(40_000_000)}"`);
    expect(bomb.length).toBeLessThan(60_000);
    expect(await readLink(bomb)).toBe('broken');
  });

  it('says so when it comes from a newer version', async () => {
    const { version } = openingDoc();
    expect(await readLink(pack(JSON.stringify({ ...openingDoc(), version: version + 1 })))).toBe(
      'newer',
    );
  });

  it('is the same as its sheet in whatever order the fields come', async () => {
    const doc = openingDoc();
    const turned = Object.fromEntries(Object.entries(doc).reverse()) as unknown as Doc;
    expect(Object.keys(turned)).not.toEqual(Object.keys(doc));
    expect(sameInLink(await docOf((await linkTo(doc)).hash), turned)).toBe(true);
    expect(sameInLink(doc, { ...doc, name: 'Another' })).toBe(false);
    expect(sameInLink(doc, { ...doc, objects: [...doc.objects].reverse() })).toBe(false);
  });
});
