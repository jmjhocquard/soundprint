import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Doc } from '../../doc/types.ts';
import type { View } from '../../editor/editor.ts';
import { PRESET_GROUPS, type Preset } from '../../editor/presets.ts';
import { factsOf } from '../../presets/shelf.ts';
import { Button } from '../controls.tsx';
import { Pick } from '../fields.tsx';
import type { PresetShelf } from '../presetShelf.ts';
import { SheetSample } from '../SheetSample.tsx';
import type { Session } from '../session.ts';

interface PresetPanelProps {
  session: Session;
  /** The presets that a person made. */
  shelf: PresetShelf;
  view: View;
  /** Whether the open sheet is drawn. It goes before its presets. */
  ready: boolean;
  /** The preset that the sheet was made with last. */
  worn: string | null;
  onUse(preset: Preset): void;
  onAll(): void;
}

/** One of each collection, so that the first look shows how far they lie apart. */
const MIXED: readonly Preset[] = PRESET_GROUPS.flatMap(({ presets }) => presets.slice(0, 1));

/** What a preset takes from the open sheet. Anything else that changes there leaves the pictures alone. */
const shownIn = ({ sound, range, details, page }: Doc) =>
  JSON.stringify([sound?.id, range, details, page]);

/** Presets beside the sheet, each drawn from the open sound. */
export function PresetPanel({ session, shelf, view, ready, worn, onUse, onAll }: PresetPanelProps) {
  const [group, setGroup] = useState('mixed');
  const mine = useSyncExternalStore(shelf.subscribe, shelf.groups);
  useEffect(() => void shelf.load(), [shelf]);
  const groups = [...mine, ...PRESET_GROUPS];
  const presets = groups.find(({ id }) => id === group)?.presets ?? MIXED;
  const doc = useSettled(view.doc, ready);
  return (
    <div className="preset-panel">
      <div className="preset-panel-top">
        <Pick<string>
          label="Show"
          value={groups.some(({ id }) => id === group) ? group : 'mixed'}
          groups={[
            { options: [{ id: 'mixed', name: 'One of each' }] },
            ...(mine.length ? [{ name: 'Yours', options: mine }] : []),
            { name: 'Collections', options: PRESET_GROUPS },
          ]}
          onChange={setGroup}
        />
        <Button
          label="See all"
          hint="Every preset, larger, with search and filters."
          onClick={onAll}
        />
      </div>
      <ul className="preset-panel-list" aria-label="Presets drawn from this sound">
        {presets.map((preset) => (
          <li key={preset.id}>
            <Tile
              {...{ session, doc, preset }}
              worn={worn === preset.id}
              onUse={() => onUse(preset)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The document as the pictures show it. It waits until the sheet is drawn and
 * a hand has let go, so that drawing them never holds up the sheet.
 */
function useSettled(doc: Doc, ready: boolean): Doc | null {
  const [settled, setSettled] = useState<Doc | null>(null);
  const same = settled !== null && shownIn(settled) === shownIn(doc);
  useEffect(() => {
    if (same || !ready) return;
    const wait = setTimeout(() => setSettled(doc), 500);
    return () => clearTimeout(wait);
  }, [doc, same, ready]);
  return settled;
}

interface TileProps {
  session: Session;
  doc: Doc | null;
  preset: Preset;
  worn: boolean;
  onUse(): void;
}

function Tile({ session, doc, preset, worn, onUse }: TileProps) {
  const dressed = useMemo(() => doc && preset.apply(doc), [preset, doc]);
  return (
    <button
      type="button"
      className="preset-tile"
      aria-pressed={worn}
      title={`${preset.name}. ${factsOf(preset).says} Brings its own colours and lettering.`}
      onClick={onUse}
    >
      <span className="preset-tile-frame">
        {dressed && <SheetSample session={session} doc={dressed} className="preset-sample" />}
      </span>
      <span className="preset-tile-name">{preset.name}</span>
    </button>
  );
}
