import { scriptOf } from '../text/shape.ts';

/** Which fonts of the library to ask for a character that the chosen one lacks, best first. */

const BY_SCRIPT: Readonly<Record<string, readonly string[]>> = {
  Arab: ['noto-sans-arabic'],
  Armn: ['noto-sans-armenian'],
  Beng: ['noto-sans-bengali'],
  Deva: ['noto-sans-devanagari'],
  Geor: ['noto-sans-georgian'],
  Hang: ['noto-sans-kr'],
  Hebr: ['noto-sans-hebrew'],
  Taml: ['noto-sans-tamil'],
  Thai: ['noto-sans-thai'],
  ...{ Hani: [], Hira: [], Kana: [] },
};

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL = /\p{Script=Hangul}/u;
const HAN = /\p{Script=Han}/u;
const WIDE = /[\u3000-\u303f\uff00-\uffef]/u;
const PICTURE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const SIGN = /[\p{S}\p{P}]/u;

/** One font for all the ideographs of a text, for the same one is drawn differently in each country. */
function eastern(text: string): readonly string[] {
  if (KANA.test(text)) return ['noto-sans-jp', 'noto-sans-sc'];
  return HANGUL.test(text) ? ['noto-sans-kr', 'noto-sans-sc'] : ['noto-sans-sc'];
}

export function standInsFor(character: string, text: string): readonly string[] {
  const script = scriptOf(character);
  if (HAN.test(character) || KANA.test(character) || WIDE.test(character)) return eastern(text);
  const own = script && BY_SCRIPT[script];
  if (own) return own;
  // These are large, so the ones for signs are only asked for signs.
  if (PICTURE.test(character)) return ['noto-emoji', 'noto-sans', 'noto-sans-jp'];
  return SIGN.test(character) ? ['noto-sans', 'noto-sans-jp'] : ['noto-sans'];
}
