import { CircleIcon } from '@phosphor-icons/react/dist/csr/Circle';
import { FolderSimpleIcon } from '@phosphor-icons/react/dist/csr/FolderSimple';
import { GrainsIcon } from '@phosphor-icons/react/dist/csr/Grains';
import { ImageIcon } from '@phosphor-icons/react/dist/csr/Image';
import { IntersectIcon } from '@phosphor-icons/react/dist/csr/Intersect';
import { LineSegmentIcon } from '@phosphor-icons/react/dist/csr/LineSegment';
import { ShapesIcon } from '@phosphor-icons/react/dist/csr/Shapes';
import { SquareIcon } from '@phosphor-icons/react/dist/csr/Square';
import { StarIcon } from '@phosphor-icons/react/dist/csr/Star';
import { TextTIcon } from '@phosphor-icons/react/dist/csr/TextT';
import { WaveformIcon } from '@phosphor-icons/react/dist/csr/Waveform';
import type { DocObject } from '../doc/types.ts';

const iconOf = (object: DocObject) => {
  switch (object.kind) {
    case 'art':
      return WaveformIcon;
    case 'text':
      return TextTIcon;
    case 'image':
      return ImageIcon;
    case 'texture':
      return GrainsIcon;
    case 'group':
      return object.masked ? IntersectIcon : FolderSimpleIcon;
    case 'shape':
      if (object.shape === 'rect') return SquareIcon;
      if (object.shape === 'ellipse') return CircleIcon;
      if (object.shape === 'line') return LineSegmentIcon;
      return object.shape === 'star' ? StarIcon : ShapesIcon;
  }
};

/** Says what kind of thing a layer is. */
export function KindIcon({ object }: { object: DocObject }) {
  const Icon = iconOf(object);
  return <Icon className="layer-kind" size={15} aria-hidden="true" />;
}
