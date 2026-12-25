import {
  BANDS,
  COLUMNS,
  FIGURE_POINTS,
  FIGURES,
  type Onset,
  type SoundMap,
} from '../audio/soundmap.ts';

/** The lists of a map, how long each is and what its values may be. */
const LISTS = {
  peakEnvelope: [COLUMNS, 0, 64],
  rmsEnvelope: [COLUMNS, 0, 64],
  spectrum: [COLUMNS * BANDS, 0, 1],
  centroid: [COLUMNS, 0, 1],
  flux: [COLUMNS, 0, 1],
  chroma: [COLUMNS * 12, 0, 1],
  correlation: [COLUMNS, -1, 1],
  balance: [COLUMNS, -1, 1],
  noisiness: [COLUMNS, 0, 1],
  figures: [FIGURES * FIGURE_POINTS * 2, -64, 64],
} as const satisfies Partial<Record<keyof SoundMap, readonly [number, number, number]>>;
type ListName = keyof typeof LISTS;
const NAMES = Object.keys(LISTS) as ListName[];

const MOST_ONSETS = 200_000;
const MOST_SECTIONS = 10_000;

type Raw = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const within = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && value >= low && value <= high;

/** Rounding in 32 bits may leave a value just outside. */
const SLACK = 1e-4;

/**
 * What was measured in a sound, from a file or from storage. Nothing in it is
 * trusted: an artwork reads these lists by position and would draw nonsense, or
 * never end, with a list that is too short or holds no numbers. Null if
 * anything is wrong, because half of a sound is of no use.
 */
export function readSoundMap(raw: unknown): SoundMap | null {
  if (!isRecord(raw)) return null;
  const { frames, channels, duration, peak, rms, onsets, tempo, sections, seed } = raw;
  if (!within(frames, 1, Number.MAX_SAFE_INTEGER) || !within(channels, 1, 64)) return null;
  if (!within(duration, 0, 1e6) || !within(peak, 0, 64) || !within(rms, 0, 64)) return null;
  if (!within(seed, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)) return null;
  const lists: Partial<Record<ListName, Float32Array>> = {};
  for (const name of NAMES) {
    const list = raw[name];
    if (list === undefined && name === 'noisiness') continue;
    const [length, low, high] = LISTS[name];
    if (!(list instanceof Float32Array) || list.length !== length) return null;
    // Written so that something that is no number fails as well.
    for (const value of list) if (!(value >= low - SLACK && value <= high + SLACK)) return null;
    lists[name] = list;
  }
  if (!Array.isArray(onsets) || onsets.length > MOST_ONSETS || !onsets.every(isOnset)) return null;
  if (!Array.isArray(sections) || sections.length < 2 || sections.length > MOST_SECTIONS) {
    return null;
  }
  if (!sections.every((at, i) => within(at, i === 0 ? 0 : sections[i - 1], 1))) return null;
  if (sections[0] !== 0 || sections.at(-1) !== 1) return null;
  if (tempo !== null) {
    if (!isRecord(tempo) || !within(tempo.bpm, 1, 1000) || !within(tempo.confidence, 0, 1.001)) {
      return null;
    }
  }
  return {
    ...{ frames, channels, duration, peak, rms, seed },
    ...(lists as Pick<SoundMap, Exclude<ListName, 'noisiness'>>),
    onsets: onsets.map(({ time, strength, pitch, pan }) => ({ time, strength, pitch, pan })),
    sections: [...sections],
    tempo: tempo && { bpm: tempo.bpm as number, confidence: tempo.confidence as number },
  };
}

const isOnset = (raw: unknown): raw is Onset =>
  isRecord(raw) &&
  within(raw.time, 0, 1) &&
  within(raw.strength, 0, 1 + SLACK) &&
  within(raw.pitch, -SLACK, 1 + SLACK) &&
  within(raw.pan, -1 - SLACK, 1 + SLACK);

/** A map as text, for a document that is taken to another computer. */
export function packSoundMap(map: SoundMap): Record<string, unknown> {
  const packed: Record<string, unknown> = { ...map };
  for (const name of NAMES) {
    const list = map[name];
    if (list) packed[name] = toLetters(list);
  }
  return packed;
}

export function unpackSoundMap(raw: unknown): SoundMap | null {
  if (!isRecord(raw)) return null;
  const whole: Record<string, unknown> = { ...raw };
  for (const name of NAMES) {
    const letters = raw[name];
    if (letters === undefined) continue;
    const list = typeof letters === 'string' ? fromLetters(letters, LISTS[name][0]) : null;
    if (!list) return null;
    whole[name] = list;
  }
  return readSoundMap(whole);
}

/** Little-endian, whatever this computer uses. */
function toLetters(list: Float32Array): string {
  const bytes = new Uint8Array(list.length * 4);
  const view = new DataView(bytes.buffer);
  list.forEach((value, i) => {
    view.setFloat32(i * 4, value, true);
  });
  const parts: string[] = [];
  // Three bytes make four letters, so parts of a multiple of three can be joined.
  for (let i = 0; i < bytes.length; i += 24_576) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24_576))));
  }
  return parts.join('');
}

function fromLetters(letters: string, length: number): Float32Array | null {
  if (letters.length !== Math.ceil((length * 4) / 3) * 4) return null;
  let raw: string;
  try {
    raw = atob(letters);
  } catch {
    return null;
  }
  if (raw.length !== length * 4) return null;
  const view = new DataView(Uint8Array.from(raw, (letter) => letter.charCodeAt(0)).buffer);
  return Float32Array.from({ length }, (_, i) => view.getFloat32(i * 4, true));
}
