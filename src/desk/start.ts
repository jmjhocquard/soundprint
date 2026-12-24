import { DEMOS, type Demo } from '../audio/demos.ts';
import { fromClassic } from '../doc/classic.ts';
import type { Doc } from '../doc/types.ts';
import { PRESETS } from '../sheet/presets.ts';
import { openingSettings } from '../studio/settings.ts';
import { loadDemo } from '../studio/sources.ts';
import { Session } from './session.ts';

/** What the studio opens with: a finished sheet of the first demo. */
export function openingDoc(): Doc {
  const [demo] = DEMOS as readonly [Demo, ...Demo[]];
  return fromClassic(
    openingSettings(
      { title: demo.title, artist: 'Soundprint demo', note: '' },
      PRESETS[1]?.id ?? '',
    ),
    { id: demo.id, name: demo.title },
  );
}

/** Demos are made again whenever a document names one. Other sounds only their owner has. */
export function openSession(): Session {
  return new Session(openingDoc(), (id) => {
    const demo = DEMOS.find((item) => item.id === id);
    return demo ? loadDemo(demo.id, new AbortController().signal) : null;
  });
}
