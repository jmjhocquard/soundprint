import type { Range } from '../art/passage.ts';
import type { SoundMap } from '../audio/soundmap.ts';
import { formatChannels, formatDecibels, formatDuration, levelsOf } from '../sheet/figures.ts';
import { DETAIL_FIELDS, type Details } from './types.ts';

/** Measured figures that a text can show, with the label they get in a table. */
export const FIGURES = [
  { id: 'length', label: 'Length', plain: true, text: '{length}' },
  { id: 'channels', label: 'Channels', plain: true, text: '{channels}' },
  { id: 'peak', label: 'Peak', plain: false, text: 'Peak {peak}' },
  { id: 'rms', label: 'RMS', plain: false, text: 'RMS {rms}' },
  { id: 'attacks', label: 'Attacks', plain: false, text: 'Attacks {attacks}' },
  { id: 'pulse', label: 'Pulse', plain: true, text: '{pulse}' },
] as const;
export type FigureId = (typeof FIGURES)[number]['id'];

export type Fields = Readonly<Record<string, string>>;

/** Everything that can stand between braces, for one sound and its details. */
export function fieldsOf(
  details: Details,
  map: SoundMap | null,
  range: Range,
  soundName = '',
): Fields {
  const fields: Record<string, string> = { file: soundName };
  for (const { id } of DETAIL_FIELDS) fields[id] = details[id]?.trim() ?? '';
  for (const { id } of FIGURES) fields[id] = '';
  if (!map) return fields;
  const whole = range.from <= 0 && range.to >= 1;
  const { peak, rms } = levelsOf(map, range);
  const at = (share: number) => formatDuration(share * map.duration);
  fields.length = whole ? at(1) : `${at(range.from)}\u2013${at(range.to)}`;
  fields.channels = formatChannels(map.channels);
  fields.peak = `${formatDecibels(peak)} dBFS`;
  fields.rms = `${formatDecibels(rms)} dBFS`;
  fields.attacks = String(
    map.onsets.filter(({ time }) => time >= range.from && time <= range.to).length,
  );
  // Only shown when the pulse is clear. Half and double time are both fair readings.
  if (map.tempo && map.tempo.confidence > 0.4) {
    fields.pulse = `${Math.round(map.tempo.bpm)} BPM`;
  }
  return fields;
}

/** Only what was filled in, not what every object has, such as `constructor`. */
const filled = (fields: Fields, id: string): string | undefined =>
  Object.hasOwn(fields, id) ? fields[id] : undefined;

const FIELD = /\{([a-z]+)\}/g;

/** A text with its fields filled in. When all of its fields are empty, so is the text. */
export function fillIn(text: string, fields: Fields): string {
  const used = [...text.matchAll(FIELD)].map(([, id]) => filled(fields, id as string));
  const known = used.filter((value) => value !== undefined);
  if (known.length > 0 && known.every((value) => value === '')) return '';
  return text.replace(FIELD, (whole, id: string) => filled(fields, id) ?? whole);
}

/** The field a text is made of, when it holds nothing else. */
export function onlyField(text: string): string | null {
  return /^\s*\{([a-z]+)\}\s*$/.exec(text)?.[1] ?? null;
}

/** A figure as a table shows it: its label, a tab, its value. Other texts stay as they are. */
export function asRow(text: string, range: Range): string {
  const figure = FIGURES.find((item) => item.text === text);
  if (!figure) return text;
  const part = figure.id === 'length' && !(range.from <= 0 && range.to >= 1);
  return `${part ? 'Passage' : figure.label}\t{${figure.id}}`;
}
