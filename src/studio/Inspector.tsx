import { Tabs } from '@base-ui/react/tabs';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { Strategy } from '../doc/page.ts';
import type { Leaf } from '../doc/types.ts';
import type { View } from '../editor/editor.ts';
import { nameOf } from '../editor/names.ts';
import { find, leavesIn } from '../editor/tree.ts';
import { GoToPart, OpenPart, type Part } from './fields.tsx';
import { holding } from './holding.ts';
import { Artwork } from './panels/Artwork.tsx';
import { PicturePanel, TexturePanel } from './panels/Picture.tsx';
import { Holding, Mixing, Position } from './panels/Position.tsx';
import { ShapePanel } from './panels/Shape.tsx';
import { SheetPanel } from './panels/Sheet.tsx';
import { TextPanel } from './panels/Text.tsx';
import type { Session } from './session.ts';

/** The parts for each kind of thing, what people come for first. Things of several kinds share too little. */
const PARTS: Record<Leaf['kind'] | 'sheet', readonly Part[]> = {
  sheet: ['Sheet', 'Words', 'Colour', 'Print', 'Motion'],
  art: ['Drawing', 'Sound', 'Colour', 'Place'],
  text: ['Type', 'Colour', 'Place'],
  image: ['Picture', 'Colour', 'Place'],
  texture: ['Texture', 'Colour', 'Place'],
  shape: ['Shape', 'Colour', 'Place'],
};

interface InspectorProps {
  session: Session;
  /** Asks for a file to take the place of a picture. */
  onPicture(instead: string): void;
  view: View;
  /** Where the sound is, 0 to 1 through the passage. */
  moment(): number;
  /** Opens what saves the sheet in motion. */
  onFilm(): void;
  hidden: boolean;
  /** In the first line, beside the name of what is selected. */
  end?: ReactNode;
}

/** The settings of whatever is selected, or of the sheet when nothing is. */
export function Inspector(props: InspectorProps) {
  const { session, view, moment, onPicture, onFilm, hidden, end } = props;
  const { editor } = session;
  const { doc, shown, selection } = view;
  const objects = selection.flatMap((id) => find(doc, id) ?? []);
  const [only] = objects;
  /** What is inside groups counts too, so that a group of artworks can be set as one. */
  const leaves = leavesIn(doc, selection).map((leaf) => shown.objects.get(leaf.id) ?? leaf);
  const art = leaves.filter((leaf) => leaf.kind === 'art');
  const texts = leaves.filter((leaf) => leaf.kind === 'text');
  const images = leaves.filter((leaf) => leaf.kind === 'image');
  const textures = leaves.filter((leaf) => leaf.kind === 'texture');
  const shapes = leaves.filter((leaf) => leaf.kind === 'shape');
  const all = (some: readonly Leaf[]) => some.length > 0 && some.length === leaves.length;
  const kinds = [...new Set(leaves.map(({ kind }) => kind))].sort().join(' ');
  const [strategy, setStrategy] = useState<Strategy>('reflow');
  const kind =
    objects.length === 0 ? 'sheet' : /^\w+$/.test(kinds) ? (kinds as Leaf['kind']) : null;
  const parts = kind && PARTS[kind];
  /** The part that was open last, for each kind. */
  const [chosen, setChosen] = useState<Partial<Record<Leaf['kind'] | 'sheet', Part>>>({});
  const part = kind && parts ? (chosen[kind] ?? (parts[0] as Part)) : null;
  const tabs = useRef<HTMLDivElement>(null);
  /** The focus goes along, because the button that was pressed goes away. That opens the part. */
  const goTo = (next: Part) => {
    const all = tabs.current?.querySelectorAll<HTMLElement>('[role="tab"]');
    all?.[parts?.indexOf(next) ?? -1]?.focus();
  };
  const open = (next: Part) => kind && setChosen((now) => ({ ...now, [kind]: next }));
  const title =
    objects.length > 1
      ? `${objects.length} objects`
      : only
        ? nameOf(doc, shown, only)
        : doc.name || 'Sheet';

  return (
    <aside
      className="desk-inspector"
      aria-label="Settings"
      data-of={kind ?? 'several'}
      hidden={hidden}
      {...holding(editor)}
    >
      <div className="panel-top">
        {/* Its tabs say that these are the settings of the sheet, and the header says which one it is. */}
        <h2 className={kind === 'sheet' ? 'unseen' : 'inspector-title'} title={title} tabIndex={-1}>
          {title}
        </h2>
        {end}
      </div>
      <OpenPart value={part}>
        {/* Things of one kind share their place in the list. Another kind or part starts at the top. */}
        <Tabs.Root className="inspector-parts" key={kinds} value={part ?? ''} onValueChange={open}>
          {parts && (
            <Tabs.List
              ref={tabs}
              className="tabs"
              aria-label="Parts of the settings"
              activateOnFocus
            >
              {parts.map((name) => (
                <Tabs.Tab key={name} value={name} className="tab">
                  {name}
                </Tabs.Tab>
              ))}
              <Tabs.Indicator className="tab-ink" />
            </Tabs.List>
          )}
          <GoToPart value={goTo}>
            <Body part={part}>
              {objects.length === 0 ? (
                <SheetPanel
                  {...{ session, editor, view, strategy, moment, onFilm }}
                  onStrategy={setStrategy}
                />
              ) : (
                // Another object starts with fields of its own, not with a number half typed for the last one.
                <div key={selection.join(' ')}>
                  {all(art) && <Artwork {...{ session, editor, view, moment }} objects={art} />}
                  {all(texts) && <TextPanel {...{ session, editor, view }} objects={texts} />}
                  {all(images) && (
                    <PicturePanel {...{ session, editor, view, onPicture }} objects={images} />
                  )}
                  {all(textures) && <TexturePanel {...{ editor, view }} objects={textures} />}
                  {all(shapes) && <ShapePanel {...{ editor, view }} objects={shapes} />}
                  <Position {...{ editor, view }} />
                  <Mixing {...{ editor, view }} />
                  <Holding {...{ editor, view }} />
                </div>
              )}
            </Body>
          </GoToPart>
        </Tabs.Root>
      </OpenPart>
    </aside>
  );
}

/**
 * The settings themselves. Without parts there is nothing for a tab to belong
 * to. They hold the focus, not the panel: a press beside them would give it to
 * the panel, and the line that explains them would go away.
 */
function Body({ part, children }: { part: Part | null; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another part starts at the top.
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [part]);
  return part ? (
    <Tabs.Panel ref={body} value={part} className="inspector-body" tabIndex={undefined}>
      {children}
    </Tabs.Panel>
  ) : (
    <div ref={body} className="inspector-body">
      {children}
    </div>
  );
}
