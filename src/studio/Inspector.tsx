import { type ReactNode, useState } from 'react';
import type { Strategy } from '../doc/page.ts';
import type { Leaf } from '../doc/types.ts';
import type { View } from '../editor/editor.ts';
import { nameOf } from '../editor/names.ts';
import { find, leavesIn } from '../editor/tree.ts';
import { holding } from './holding.ts';
import { Artwork } from './panels/Artwork.tsx';
import { PicturePanel, TexturePanel } from './panels/Picture.tsx';
import { Holding, Mixing, Position } from './panels/Position.tsx';
import { ShapePanel } from './panels/Shape.tsx';
import { SheetPanel } from './panels/Sheet.tsx';
import { TextPanel } from './panels/Text.tsx';
import type { Session } from './session.ts';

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
  /** Under the settings. */
  foot?: ReactNode;
}

/** The settings of whatever is selected, or of the sheet when nothing is. */
export function Inspector(props: InspectorProps) {
  const { session, view, moment, onPicture, onFilm, hidden, end, foot } = props;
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
  const title =
    objects.length > 1
      ? `${objects.length} objects`
      : only
        ? nameOf(doc, shown, only)
        : doc.name || 'Sheet';

  return (
    <aside className="desk-inspector" aria-label="Settings" hidden={hidden} {...holding(editor)}>
      <div className="panel-top">
        <h2 className="inspector-title" title={title} tabIndex={-1}>
          {title}
        </h2>
        {end}
      </div>
      {/* Things of one kind share their place in the list. Another kind starts at the top. */}
      <div className="inspector-body" key={kinds}>
        {objects.length === 0 ? (
          <SheetPanel
            {...{ session, editor, view, strategy, moment, onFilm }}
            onStrategy={setStrategy}
          />
        ) : (
          // Another object starts with fields of its own, not with a number half typed for the last one.
          <div key={selection.join(' ')}>
            <Position {...{ editor, view }} />
            {all(art) && <Artwork {...{ session, editor, view }} objects={art} />}
            {all(texts) && <TextPanel {...{ session, editor, view }} objects={texts} />}
            {all(images) && (
              <PicturePanel {...{ session, editor, view, onPicture }} objects={images} />
            )}
            {all(textures) && <TexturePanel {...{ editor, view }} objects={textures} />}
            {all(shapes) && <ShapePanel {...{ editor, view }} objects={shapes} />}
            <Mixing {...{ editor, view }} />
            <Holding {...{ editor, view }} />
          </div>
        )}
      </div>
      {foot}
    </aside>
  );
}
