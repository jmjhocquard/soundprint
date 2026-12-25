import type { Placement } from '../doc/page.ts';
import * as act from '../editor/actions.ts';
import type { Editor, View } from '../editor/editor.ts';
import { edgesOf, frameOf } from '../editor/geometry.ts';
import { tracks } from '../editor/snap.ts';
import { at, matrixOf } from '../scene/matrix.ts';
import type { Camera, Size } from './camera.ts';
import { gripsOf, holdOf, type Marks } from './hand.ts';

interface OverlayProps {
  view: View;
  editor: Editor;
  camera: Camera;
  size: Size;
  marks: Marks;
  aids: boolean;
  editing: boolean;
  length(millimetres: number): string;
}

/** Guides, outlines and handles. Drawn over the picture and never part of it. */
export function Overlay({
  view,
  editor,
  camera,
  size,
  marks,
  aids,
  editing,
  length,
}: OverlayProps) {
  const { doc, shown, selection, inside } = view;
  const { scale } = camera;
  const px = (x: number) => x * scale + camera.x;
  const py = (y: number) => y * scale + camera.y;
  const box = (place: Placement) => {
    const matrix = matrixOf(place);
    const { width: w, height: h } = place;
    return (
      [
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ] as const
    )
      .map(([x, y]) => at(matrix, x, y))
      .map(([x, y]) => `${px(x)},${py(y)}`)
      .join(' ');
  };
  const hold = editing && !marks.busy ? holdOf(editor) : null;
  const grips = hold && gripsOf(hold.box, hold.handles, scale);
  const several = selection.length > 1;
  const outlined = selection.flatMap((id) => {
    const place = act.boxOf(doc, shown, [id]);
    return place ? [{ id, place }] : [];
  });
  const hovered = marks.hover !== null && !selection.includes(marks.hover) && marks.hover;
  const hover = hovered ? act.boxOf(doc, shown, [hovered]) : null;
  const around = inside !== null ? act.boxOf(doc, shown, [inside]) : null;
  return (
    <svg className="desk-overlay" width={size.width} height={size.height} aria-hidden="true">
      {aids && <Aids {...{ view, px, py, scale, size }} held={marks.guide} />}
      {around && <polygon className="mark-inside" points={box(around)} />}
      {hover && <polygon className="mark-hover" points={box(hover)} />}
      {outlined.map(({ id, place }) => (
        <polygon key={id} className="mark-under" points={box(place)} />
      ))}
      {outlined.map(({ id, place }) => (
        <polygon
          key={id}
          className="mark-selected"
          data-id={id}
          data-several={several || undefined}
          points={box(place)}
        />
      ))}
      {hold && several && <polygon className="mark-around" points={box(hold.box)} />}
      {hold && grips && (
        <g className="grips">
          <line
            x1={px(grips.turn.x)}
            y1={py(grips.turn.y)}
            x2={px(
              at(matrixOf(hold.box), hold.box.width / 2, hold.box.flipY ? hold.box.height : 0)[0],
            )}
            y2={py(
              at(matrixOf(hold.box), hold.box.width / 2, hold.box.flipY ? hold.box.height : 0)[1],
            )}
          />
          <circle cx={px(grips.turn.x)} cy={py(grips.turn.y)} r={4.5} data-grip="turn" />
          {grips.grips.map(({ handle, x, y }) => (
            <rect
              key={`${handle.x} ${handle.y}`}
              data-grip={`${handle.x} ${handle.y}`}
              x={-4}
              y={-4}
              width={8}
              height={8}
              transform={`translate(${px(x)} ${py(y)}) rotate(${hold.box.turn})`}
            />
          ))}
        </g>
      )}
      {marks.lines.map(({ axis, at, from, to }) =>
        axis === 'x' ? (
          <line
            key={`x${at}`}
            className="mark-snap"
            x1={px(at)}
            x2={px(at)}
            y1={py(from)}
            y2={py(to)}
          />
        ) : (
          <line
            key={`y${at}`}
            className="mark-snap"
            y1={py(at)}
            y2={py(at)}
            x1={px(from)}
            x2={px(to)}
          />
        ),
      )}
      {marks.gaps.map(({ axis, from, to, at }) => {
        const level = axis === 'x';
        const [x1, x2] = level ? [px(from), px(to)] : [px(at), px(at)];
        const [y1, y2] = level ? [py(at), py(at)] : [py(from), py(to)];
        return (
          <g key={`${axis}${from}`} className="mark-gap">
            <line {...{ x1, x2, y1, y2 }} />
            <text x={(x1 + x2) / 2 + (level ? 0 : 6)} y={(y1 + y2) / 2 - (level ? 5 : -4)}>
              {length(to - from)}
            </text>
          </g>
        );
      })}
      {marks.area && <polygon className="mark-area" points={box(frameOf(marks.area))} />}
      {marks.line && (
        <line
          className="mark-selected"
          {...{ x1: px(marks.line.from.x), y1: py(marks.line.from.y) }}
          {...{ x2: px(marks.line.to.x), y2: py(marks.line.to.y) }}
        />
      )}
      {marks.note && (
        <foreignObject x={marks.note.x + 14} y={marks.note.y + 16} width={220} height={28}>
          <span className="mark-note">{marks.note.text}</span>
        </foreignObject>
      )}
    </svg>
  );
}

interface AidsProps {
  view: View;
  px(x: number): number;
  py(y: number): number;
  scale: number;
  size: Size;
  held: Marks['guide'];
}

/** Margins, bleed, safe area, grid and guides. */
function Aids({ view: { doc }, px, py, scale, size, held }: AidsProps) {
  const { width, height, margin, safe, bleed } = doc.page;
  const { grid, guides } = doc;
  const frame = (inset: number) => ({
    ...{ x: px(inset), y: py(inset) },
    width: Math.max(0, width - inset * 2) * scale,
    height: Math.max(0, height - inset * 2) * scale,
  });
  const columns = grid.shown ? tracks(width, margin, grid.columns, grid.gutter) : [];
  const rows = grid.shown ? tracks(height, margin, grid.rows, grid.gutter) : [];
  const lines =
    grid.shown && grid.baseline * scale >= 3
      ? Array.from(
          { length: Math.min(2000, Math.floor((height - margin * 2) / grid.baseline + 1e-6) + 1) },
          (_, i) => margin + i * grid.baseline,
        )
      : [];
  return (
    <g className="aids">
      {bleed > 0 && <rect className="aid-trim" {...frame(0)} />}
      {safe > 0 && <rect className="aid-safe" {...frame(safe)} />}
      {grid.shown && margin > 0 && <rect className="aid-margin" {...frame(margin)} />}
      {columns.map(([from, to]) => (
        <rect
          key={`c${from}`}
          className="aid-track"
          {...{ x: px(from), y: py(margin), width: (to - from) * scale }}
          height={Math.max(0, height - margin * 2) * scale}
        />
      ))}
      {rows.map(([from, to]) => (
        <rect
          key={`r${from}`}
          className="aid-track"
          {...{ x: px(margin), y: py(from), height: (to - from) * scale }}
          width={Math.max(0, width - margin * 2) * scale}
        />
      ))}
      {lines.map((at) => (
        <line
          key={`b${at}`}
          className="aid-baseline"
          {...{ x1: px(margin), x2: px(width - margin), y1: py(at), y2: py(at) }}
        />
      ))}
      {guides.across.map((at, i) => (
        <line
          // biome-ignore lint/suspicious/noArrayIndexKey: a guide is known by its place in the list
          key={`x${i}`}
          className="aid-guide"
          data-held={(held?.axis === 'x' && held.index === i) || undefined}
          {...{ x1: px(at), x2: px(at), y1: 0, y2: size.height }}
        />
      ))}
      {guides.down.map((at, i) => (
        <line
          // biome-ignore lint/suspicious/noArrayIndexKey: a guide is known by its place in the list
          key={`y${i}`}
          className="aid-guide"
          data-held={(held?.axis === 'y' && held.index === i) || undefined}
          {...{ x1: 0, x2: size.width, y1: py(at), y2: py(at) }}
        />
      ))}
    </g>
  );
}

/** Bounds of the upright box around one placement, in pixels of the stage. */
export function onStage(place: Placement, { scale, x, y }: Camera) {
  const { left, top, right, bottom } = edgesOf(place);
  return {
    left: left * scale + x,
    top: top * scale + y,
    right: right * scale + x,
    bottom: bottom * scale + y,
  };
}
