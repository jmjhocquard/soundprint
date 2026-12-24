import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { DEMOS } from '../audio/demos.ts';
import { fromClassic } from '../doc/classic.ts';
import { PRESETS } from '../sheet/presets.ts';
import { openingSettings } from '../studio/settings.ts';
import { loadDemo } from '../studio/sources.ts';
import { Stage, type StageHandle } from './Stage.tsx';
import { Session } from './session.ts';

const demo = DEMOS[0] as (typeof DEMOS)[number];

export function App() {
  const [session] = useState(
    () =>
      new Session(
        fromClassic(
          openingSettings(
            { title: demo.title, artist: 'Soundprint demo', note: '' },
            PRESETS[1]?.id ?? '',
          ),
          { id: demo.id, name: demo.title },
        ),
      ),
  );
  const { editor } = session;
  const view = useSyncExternalStore(editor.subscribe, () => editor.view);
  const stage = useRef<StageHandle>(null);
  useEffect(() => {
    const stop = new AbortController();
    loadDemo(demo.id, stop.signal).then(
      ({ map }) => session.addSound(demo.id, map),
      () => {},
    );
    return () => stop.abort();
  }, [session]);
  const length = useMemo(() => (mm: number) => `${Math.round(mm * 10) / 10}`, []);
  return (
    <main style={{ height: '100dvh', display: 'grid' }}>
      <Stage
        ref={stage}
        {...{ editor, view, length }}
        pictures={session.pictures}
        tool="select"
        snapTo={{ sheet: true, guides: true, grid: true, objects: true }}
        aids
        clean={false}
        onDraw={() => {}}
        onEnter={() => {}}
        onZoom={() => {}}
        onMenu={() => {}}
      />
    </main>
  );
}
