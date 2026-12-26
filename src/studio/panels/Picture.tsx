import { ShuffleIcon } from '@phosphor-icons/react/dist/csr/Shuffle';
import type { ImageObject, Leaf, TextureKind, TextureObject } from '../../doc/types.ts';
import { adjust } from '../../editor/adjust.ts';
import { nextSeed } from '../../editor/artwork.ts';
import { Button, Choice, Fader } from '../controls.tsx';
import { Length, Pick, Section } from '../fields.tsx';
import { InkField } from '../PaintField.tsx';
import type { Session } from '../session.ts';
import { shared } from '../shared.ts';
import type { PanelProps } from './Position.tsx';

interface PictureProps extends PanelProps {
  session: Session;
  /** As they are seen. At least one. */
  objects: readonly ImageObject[];
  onPicture(instead: string): void;
}

const FITS: readonly { id: ImageObject['fit']; name: string; hint: string }[] = [
  { id: 'cover', name: 'Fill', hint: 'Fills the frame. What does not fit is cut off.' },
  { id: 'contain', name: 'Whole', hint: 'Shows the whole picture inside the frame.' },
  { id: 'stretch', name: 'Stretch', hint: 'Pulls the picture to the shape of the frame.' },
];
type Treatment = ImageObject['treatment'];
const TREATMENTS: readonly { id: Treatment; name: string }[] = [
  { id: 'none', name: 'As it is' },
  { id: 'grey', name: 'Greys' },
  { id: 'duotone', name: 'One ink' },
  { id: 'halftone', name: 'Halftone dots' },
  { id: 'dither', name: 'Dithered' },
];

/** What part of a picture shows, and how it is printed. */
export function PicturePanel({ session, editor, view, objects, onPicture }: PictureProps) {
  const [first] = objects as readonly [ImageObject, ...ImageObject[]];
  const { palette } = view.doc;
  const edit = (label: string, part: Partial<ImageObject>, gesture?: string): void =>
    editor.edit(
      label,
      (now, seen) =>
        adjust(now, seen, view.selection, (leaf: Leaf) =>
          leaf.kind === 'image' ? { ...leaf, ...part } : leaf,
        ),
      gesture,
    );
  const treatment = shared(objects, (object) => object.treatment);
  const { fit, focus, zoom, place, natural } = first;
  // The picture can be moved only in the direction in which more or less of it shows.
  const share = place.width / place.height / (natural.width / natural.height);
  const [across, down] =
    fit === 'stretch'
      ? [zoom !== 1, zoom !== 1]
      : fit === 'cover'
        ? [zoom !== 1 || share < 0.999, zoom !== 1 || share > 1.001]
        : [zoom !== 1 || share > 1.001, zoom !== 1 || share < 0.999];
  const lost = objects.some(({ asset }) => !session.pictures.get(asset));
  return (
    <Section part="Picture" title="Picture">
      {lost && <p className="caution">This picture is missing. Choose it again to show it.</p>}
      {objects.length === 1 && (
        <Button
          className="hold"
          label={lost ? 'Choose the picture' : 'Choose another picture'}
          onClick={() => onPicture(first.id)}
        />
      )}
      <Choice<ImageObject['fit']>
        label="Fit"
        value={shared(objects, (object) => object.fit) ?? ('' as ImageObject['fit'])}
        options={FITS}
        onChange={(next) => edit('Fit picture', { fit: next })}
      />
      <Fader
        label="Zoom"
        hint="How large the picture is in its frame."
        value={Math.round(zoom * 100)}
        rest={100}
        {...{ min: 10, max: 500, step: 1, unit: '%' }}
        onChange={(next) => edit('Zoom picture', { zoom: next / 100 }, 'picture zoom')}
      />
      {across && (
        <Fader
          label="Across"
          hint="Which part of the picture shows, from its left edge to its right."
          value={Math.round(focus.x * 100)}
          rest={50}
          {...{ min: 0, max: 100, step: 1, unit: '%' }}
          onChange={(x) =>
            edit('Move picture in its frame', { focus: { ...focus, x: x / 100 } }, 'focus x')
          }
        />
      )}
      {down && (
        <Fader
          label="Down"
          hint="Which part of the picture shows, from its top edge to its foot."
          value={Math.round(focus.y * 100)}
          rest={50}
          {...{ min: 0, max: 100, step: 1, unit: '%' }}
          onChange={(y) =>
            edit('Move picture in its frame', { focus: { ...focus, y: y / 100 } }, 'focus y')
          }
        />
      )}
      <Pick<Treatment>
        label="Print"
        hint="How the picture is printed. Halftone dots stay sharp at every size."
        value={treatment}
        groups={[{ options: TREATMENTS }]}
        onChange={(next) => edit('Change picture', { treatment: next })}
      />
      {treatment !== null && treatment !== 'none' && treatment !== 'grey' && (
        <InkField
          label="Colour"
          hint="The ink the picture is printed in. The paper shows where it is light."
          value={first.colour}
          palette={palette}
          onChange={(colour, held) =>
            edit('Change colour', { colour }, held ? 'picture colour' : undefined)
          }
        />
      )}
    </Section>
  );
}

interface TextureProps extends PanelProps {
  objects: readonly TextureObject[];
}

const SURFACES: readonly { id: TextureKind; name: string }[] = [
  { id: 'paper', name: 'Paper' },
  { id: 'grain', name: 'Film grain' },
  { id: 'fibres', name: 'Fibres' },
  { id: 'speckle', name: 'Speckle' },
  { id: 'copy', name: 'Photocopy' },
  { id: 'screen', name: 'Print screen' },
];

/** A surface that is worked out, never a photograph, and the same at every size. */
export function TexturePanel({ editor, view, objects }: TextureProps) {
  const [first] = objects as readonly [TextureObject, ...TextureObject[]];
  const { page, palette } = view.doc;
  const short = Math.min(page.width, page.height);
  const edit = (
    label: string,
    change: (object: TextureObject) => TextureObject,
    gesture?: string,
  ): void =>
    editor.edit(
      label,
      (now, seen) =>
        adjust(now, seen, view.selection, (leaf: Leaf) =>
          leaf.kind === 'texture' ? change(leaf) : leaf,
        ),
      gesture,
    );
  return (
    <Section
      part="Texture"
      title="Texture"
      extra={
        <Button
          bare
          label="Draw another version"
          icon={<ShuffleIcon size={16} />}
          onClick={() =>
            edit('Draw another version', (object) => ({ ...object, seed: nextSeed(object.seed) }))
          }
        />
      }
    >
      <Pick<TextureKind>
        label="Kind"
        value={shared(objects, ({ texture }) => texture)}
        groups={[{ options: SURFACES }]}
        onChange={(texture) => edit('Change texture', (object) => ({ ...object, texture }))}
      />
      <Fader
        label="Amount"
        hint="How strongly the texture shows."
        value={Math.round(first.amount * 100)}
        rest={35}
        {...{ min: 0, max: 100, step: 1, unit: '%' }}
        onChange={(amount) =>
          edit('Change amount', (object) => ({ ...object, amount: amount / 100 }), 'amount')
        }
      />
      <div className="nums">
        <Length
          label="Grain"
          hint="Size of one grain on the printed sheet. It stays the same at every resolution."
          page={page.unit}
          min={short / 5000}
          max={short / 10}
          value={shared(objects, ({ grain }) => grain)}
          onCommit={(grain) => edit('Change grain', (object) => ({ ...object, grain }))}
        />
      </div>
      <InkField
        label="Colour"
        hint="The colour of the grain."
        value={first.colour}
        palette={palette}
        onChange={(colour, held) =>
          edit(
            'Change colour',
            (object) => ({ ...object, colour }),
            held ? 'texture colour' : undefined,
          )
        }
      />
    </Section>
  );
}
