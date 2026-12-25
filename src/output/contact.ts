import { type Matrix, times } from '../scene/matrix.ts';
import type { PathNode, Scene, SceneNode } from '../scene/types.ts';
import { rectOutline } from './trace.ts';

/** Many sheets on one, as vectors, so that a PDF of it is as sharp as each of them. */

/** Moves nodes as they are. What they measure in their own coordinates goes along. */
export function carried(nodes: readonly SceneNode[], by: Matrix): SceneNode[] {
  return nodes.map((node) =>
    node.kind === 'branch'
      ? {
          ...node,
          mask: node.mask && carried(node.mask, by),
          children: carried(node.children, by),
        }
      : { ...node, matrix: times(by, node.matrix) },
  );
}

/**
 * A sheet as one thing on another, cut at its trimmed edge. It lies on paper of
 * its own, or its inks would mix with what is below.
 */
export function placed(scene: Scene, id: string, x: number, y: number, scale: number): SceneNode {
  const { width, height, ground, title } = scene;
  const to: Matrix = [scale, 0, 0, scale, x, y];
  const area = (fill: PathNode['fill']): PathNode => ({
    ...{ kind: 'path', id: `${id}-paper`, name: 'Paper', matrix: to },
    outline: rectOutline([0, 0, width, height]),
    ...{ evenOdd: false, fill, stroke: null, alpha: 1, blend: 'normal' },
  });
  return {
    ...{ kind: 'branch', id, name: title, alpha: 1, blend: 'normal' },
    mask: [area({ type: 'solid', hex: '#000000', alpha: 1 })],
    children: [area(ground), ...carried(scene.nodes, to)],
  };
}

export interface Cells {
  columns: number;
  rows: number;
  /** Of the sheet itself, without its words. */
  width: number;
  height: number;
  /** From one to the next, over and down. */
  across: number;
  down: number;
}

/** The arrangement that shows sheets of one shape as large as they can be. */
export function cellsFor(
  count: number,
  ratio: number,
  room: { width: number; height: number },
  { gap, words }: { gap: number; words: number },
): Cells {
  let best: Cells | null = null;
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.ceil(Math.max(1, count) / columns);
    const most = {
      width: (room.width - gap * (columns - 1)) / columns,
      height: (room.height - gap * (rows - 1)) / rows - words,
    };
    const width = Math.min(most.width, most.height * ratio);
    if (width <= 0 || (best && width <= best.width)) continue;
    const height = width / ratio;
    // The last column ends where the sheet does.
    const across = columns > 1 ? (room.width - width) / (columns - 1) : room.width + gap;
    best = { columns, rows, width, height, across, down: height + words + gap };
  }
  // Too many to be told apart. They get what there is.
  return best ?? cellsFor(count, ratio, room, { gap: gap / 2, words: words / 2 });
}
