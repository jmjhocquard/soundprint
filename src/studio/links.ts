import { DEMOS } from '../audio/demos.ts';
import { fromClassic } from '../doc/classic.ts';
import { LIMITS, readDocText } from '../doc/read.ts';
import type { Doc } from '../doc/types.ts';
import { walk } from '../editor/tree.ts';
import { LOCAL } from '../fonts/local.ts';
import { decodeSettings } from '../v1/settings.ts';
import { assetsOf, soundsOf } from './files.ts';

/** A sheet in the address of the page. Nothing after the # is ever sent to a server. */
const KEY = '#d=';
/** Links of 1.x. They hold settings, from which the same sheet is made. */
const OLD_KEY = '#s=';

/** Longer addresses are cut short by some of the programs they are sent with. */
const MOST_LETTERS = 16_000;

export type Linked = { doc: Doc } | 'broken' | 'newer' | null;

const OWN = 'soundprint-document';

let shown: Doc | null = null;
/** The document that the link in the address stands for, as it was then. */
export const inAddress = (): Doc | null => shown;
/** Says which document the link in the address has become. */
export function setAddress(doc: Doc): void {
  shown = doc;
}
/** Puts a link to the open document into the address, with the name the document is kept under. */
export function putInAddress(doc: Doc, hash: string, id: string): void {
  shown = doc;
  window.history.replaceState({ [OWN]: id }, '', hash);
}
/** Takes the link away. The sheet is another by now. */
export function clearAddress(): void {
  const { pathname, search } = window.location;
  window.history.replaceState(null, '', pathname + search);
}
/** Whose link is in the address, if this window put it there. That lasts when the page is loaded again. */
export function ownLink(): string | null {
  const { state } = window.history;
  const id: unknown = state && typeof state === 'object' ? state[OWN] : null;
  return typeof id === 'string' ? id : null;
}

let following = false;
/** Whether the page is about to load again for the link in its address, which has to stay there. */
export const isFollowing = (): boolean => following;
/** Loads the page again with this link. Saving what was open may have taken it out of the address. */
export function followLink(hash: string): void {
  following = true;
  window.history.replaceState(null, '', hash);
  window.location.reload();
}

export const hasLink = (hash: string): boolean => hash.startsWith(KEY) || hash.startsWith(OLD_KEY);

/** The sheet of a link. Links come from anywhere, so they are read as strictly as files. */
export async function readLink(hash: string): Promise<Linked> {
  if (hash.startsWith(OLD_KEY)) {
    const settings = decodeSettings(hash.slice(OLD_KEY.length));
    const [demo] = DEMOS;
    if (!settings || !demo) return 'broken';
    const doc = fromClassic(settings, { id: demo.id, name: demo.title });
    return { doc: { ...doc, name: settings.title.trim() || doc.name } };
  }
  if (!hash.startsWith(KEY)) return null;
  try {
    const packed = hash.slice(KEY.length);
    if (packed.length > MOST_LETTERS * 4) return 'broken';
    const read = readDocText(await unpack(packed));
    if (read.ok) return { doc: read.doc };
    return read.reason === 'newer' ? 'newer' : 'broken';
  } catch {
    return 'broken';
  }
}

/** What a link to a document leaves out, or that it cannot be made at all. */
export type Left = 'pictures' | 'sound' | 'fonts' | 'series';
export type Link = { hash: string; without: Left[] } | { hash: null };

/** Fields can come in another order from storage than from a link. */
const inOneOrder = (doc: Doc): string => {
  const { series: _, ...one } = doc;
  return JSON.stringify(one, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );
};
/** Whether a link to one of them would show the other. */
export const sameInLink = (a: Doc, b: Doc): boolean => inOneOrder(a) === inOneOrder(b);

/** A document as the end of an address. What it shows of other files stays behind. */
export async function linkTo(doc: Doc): Promise<Link> {
  // A series would soon be too long, and its sounds stay behind anyway.
  const { series, ...one } = doc;
  const text = await pack(JSON.stringify(one));
  if (text.length > MOST_LETTERS) return { hash: null };
  const left: Record<Left, boolean> = {
    pictures: assetsOf(one.objects).length > 0,
    sound: soundsOf(one).length > 0,
    fonts: [...walk(one.objects)].some(
      ({ object }) => object.kind === 'text' && object.style.font.startsWith(LOCAL),
    ),
    series: (series?.sheets.length ?? 0) > 0,
  };
  return {
    hash: KEY + text,
    without: (Object.keys(left) as Left[]).filter((what) => left[what]),
  };
}

const through = (data: BlobPart, stream: CompressionStream | DecompressionStream) =>
  new Blob([data]).stream().pipeThrough(stream);

async function pack(text: string): Promise<string> {
  const stream = through(text, new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let letters = '';
  for (const byte of bytes) letters += String.fromCharCode(byte);
  return btoa(letters).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function unpack(packed: string): Promise<string> {
  const letters = atob(packed.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(letters, (letter) => letter.charCodeAt(0));
  const reader = through(bytes, new DecompressionStream('deflate-raw')).getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  // A few letters can unfold into gigabytes, so it is counted while it unfolds.
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    text += decoder.decode(next.value, { stream: true });
    if (text.length > LIMITS.json) {
      await reader.cancel();
      throw new RangeError('That is no document of this size.');
    }
  }
  return text + decoder.decode();
}
