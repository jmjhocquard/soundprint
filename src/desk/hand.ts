import { nudgeOf } from '../doc/formats.ts';
import type { Placement } from '../doc/page.ts';
import type { Doc, ShapeKind } from '../doc/types.ts';
import * as act from '../editor/actions.ts';
import { type Marked, pullTo, turnTo } from '../editor/drag.ts';
import type { Editor, Gesture } from '../editor/editor.ts';
import {
  boundsOfAll,
  type Edges,
  HANDLES,
  type Handle,
  handlesOf,
  keepsShape,
} from '../editor/geometry.ts';
import { addGuide, dropGuide, guidesOf, moveGuide } from '../editor/guides.ts';
import { selectable, touched, under } from '../editor/pick.ts';
import {
  type Axis,
  type Gap,
  linesAt,
  linesOf,
  type SnapTo,
  snapBox,
  snapEdge,
} from '../editor/snap.ts';
import { find, isHeld, leavesIn } from '../editor/tree.ts';
import { at, matrixOf } from '../scene/matrix.ts';
import { type Camera, panned, toPage, zoomed } from './camera.ts';

/** What the sheet shows on top of the picture while it is worked on. */
export interface Marks {
  hover: string | null;
  area: Edges | null;
  /** A line that is being drawn. */
  line: { from: Point; to: Point } | null;
  lines: readonly Marked[];
  gaps: readonly Gap[];
  /** A few words at the pointer: a size, an angle, a distance. */
  note: { x: number; y: number; text: string } | null;
  /** The guide under the pointer, or in the hand. */
  guide: { axis: Axis; index: number } | null;
  /** A gesture is going on, so the handles stay out of the way. */
  busy: boolean;
}
export const NO_MARKS: Marks = {
  ...{ hover: null, area: null, line: null, lines: [], gaps: [], note: null, busy: false },
  guide: null,
};

export type Tool = 'select' | 'pan' | Drawable;
export type Drawable = 'text' | 'art' | Exclude<ShapeKind, 'path'>;

export interface HandHost {
  editor: Editor;
  camera(): Camera;
  setCamera(camera: Camera): void;
  tool(): Tool;
  /** A new object of the current tool was drawn, or, when both ends are the same, a point clicked. */
  draw(tool: Drawable, from: Point, to: Point): void;
  mark(marks: Marks): void;
  snapTo(): SnapTo | null;
  /** How wide the rulers are along the top and the left. 0 when they are not shown. */
  rulers(): number;
  /** Whether the guides are shown, and so can be taken hold of. */
  guides(): boolean;
  /** A guide is pulled out of a ruler, so guides have to be seen. */
  guiding(): void;
  /** Lengths as the page shows them. */
  length(millimetres: number): string;
  cursor(name: string): void;
  /** Goes into an object: its words, or a group, where `leaf` is what was pointed at. */
  enter(id: string, leaf: string): void;
}

/** A pointer event, as far as it matters here. `x` and `y` are pixels of the stage. */
export interface Touch {
  id: number;
  x: number;
  y: number;
  kind: string;
  button: number;
  shift: boolean;
  alt: boolean;
  /** Control, or Command on a Mac. */
  command: boolean;
}

export interface Point {
  x: number;
  y: number;
}

/** What a pointer that is down does as it moves. */
interface Work {
  /** Called once the pointer has gone further than a click. */
  move(now: Touch, page: Point): void;
  end(now: Touch): void;
  cancel(): void;
}

/** Distance of the turning handle from the box, in pixels. */
export const TURN_AWAY = 24;

/** Corners in the order their cursors follow each other. */
const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const;

export function cursorOf({ turn, flipX, flipY }: Placement, handle: Handle): string {
  const angle =
    (Math.atan2(handle.y * (flipY ? -1 : 1), handle.x * (flipX ? -1 : 1)) * 180) / Math.PI + turn;
  return CURSORS[((Math.round(angle / 45) % 4) + 4) % 4] as string;
}

/** Where the handles of a box are on the page, and the one that turns it. */
export function gripsOf(box: Placement, handles: readonly Handle[], scale: number) {
  const matrix = matrixOf(box);
  const grips = handles.map((handle) => {
    const [x, y] = at(matrix, ((handle.x + 1) / 2) * box.width, ((handle.y + 1) / 2) * box.height);
    return { handle, x, y };
  });
  // Always on the side that looks up, also when the object is mirrored.
  const up = box.flipY ? box.height + TURN_AWAY / scale : -TURN_AWAY / scale;
  const [x, y] = at(matrix, box.width / 2, up);
  return { grips, turn: { x, y } };
}

const CORNERS = HANDLES.filter(({ x, y }) => x !== 0 && y !== 0);

/** The box around a selection with what can be done to it. Null when nothing can. */
export function holdOf(editor: Editor): {
  ids: readonly string[];
  box: Placement;
  handles: readonly Handle[];
  even: boolean;
} | null {
  const { selection: ids, doc, shown } = editor.view;
  const box = ids.length > 0 && !ids.some((id) => isHeld(doc, id)) && act.boxOf(doc, shown, ids);
  if (!box) return null;
  const leaf = ids.length === 1 ? shown.objects.get(ids[0] as string) : undefined;
  if (!leaf) return { ids, box, handles: CORNERS, even: true };
  return { ids, box, handles: handlesOf(leaf), even: keepsShape(leaf) };
}

/** Turns what pointers do on the stage into edits. It knows nothing of React or the DOM. */
export class Hand {
  readonly #host: HandHost;
  readonly #down = new Map<number, Touch>();
  #work: { by: number; from: Touch; started: boolean; work: Work } | null = null;
  #pinch: { apart: number; x: number; y: number; camera: Camera } | null = null;
  #last: { time: number; id: string | null; x: number; y: number } | null = null;
  #hover: string | null = null;
  #near: string | null = null;

  constructor(host: HandHost) {
    this.#host = host;
  }

  get busy(): boolean {
    return this.#work !== null || this.#pinch !== null;
  }

  down(touch: Touch, time: number): void {
    this.#down.set(touch.id, touch);
    if (this.#down.size === 2 && touch.kind === 'touch') {
      // The first finger was not meant to edit anything.
      this.cancel();
      this.#startPinch();
      return;
    }
    if (this.busy || this.#down.size > 1) return;
    if (touch.button > 1 || (touch.button !== 0 && touch.kind !== 'mouse')) return;
    const work = this.#begin(touch, time);
    if (work) this.#work = { by: touch.id, from: touch, started: false, work };
  }

  move(touch: Touch): void {
    if (this.#down.has(touch.id)) this.#down.set(touch.id, touch);
    if (this.#pinch) {
      this.#movePinch();
      return;
    }
    const { camera } = this.#host;
    if (!this.#work) {
      if (touch.kind !== 'touch' && this.#down.size === 0) this.#look(touch);
      return;
    }
    const { by, from, started, work } = this.#work;
    if (by !== touch.id) return;
    const far = Math.hypot(touch.x - from.x, touch.y - from.y);
    if (!started && far < (touch.kind === 'mouse' ? 3 : 8)) return;
    this.#work.started = true;
    work.move(touch, toPage(camera(), touch.x, touch.y));
  }

  up(touch: Touch): void {
    this.#down.delete(touch.id);
    if (this.#pinch) {
      if (this.#down.size < 2) this.#pinch = null;
      return;
    }
    if (this.#work?.by !== touch.id) return;
    const { work } = this.#work;
    this.#work = null;
    work.end(touch);
    this.#hover = null;
    this.#host.mark(NO_MARKS);
    if (touch.kind !== 'touch') this.#look(touch);
  }

  /** The system took the pointer away, or a person pressed Escape. */
  cancel(id?: number): void {
    if (id !== undefined) {
      this.#down.delete(id);
      if (this.#down.size < 2) this.#pinch = null;
      if (this.#work?.by !== id) return;
    }
    const work = this.#work?.work;
    this.#work = null;
    work?.cancel();
    this.#host.mark(NO_MARKS);
  }

  leave(): void {
    if (this.busy || (this.#hover === null && this.#near === null)) return;
    this.#hover = null;
    this.#near = null;
    this.#host.mark(NO_MARKS);
  }

  /** Selects what a menu is about to be opened for, unless it is selected already. */
  aim(x: number, y: number): void {
    const { editor, camera } = this.#host;
    const found = this.#pick(toPage(camera(), x, y), 'mouse', false);
    const { selection } = editor.view;
    if (!found.some((id) => selection.includes(id))) editor.select(found.slice(0, 1));
  }

  /** Shows what a click would take hold of. */
  #look(touch: Touch): void {
    const { camera, tool, cursor } = this.#host;
    const now = tool();
    const ruler = this.#ruler(touch);
    if (ruler) {
      cursor(ruler === 'x' ? 'ew-resize' : ruler === 'y' ? 'ns-resize' : 'default');
      this.#show(null, null);
      return;
    }
    if (now !== 'select') {
      cursor(now === 'pan' ? 'grab' : 'crosshair');
      return;
    }
    const page = toPage(camera(), touch.x, touch.y);
    const grip = this.#grip(touch);
    let hover: string | null = null;
    const guide = grip ? null : this.#guide(touch, page);
    if (guide) cursor(guide.axis === 'x' ? 'ew-resize' : 'ns-resize');
    else if (grip) cursor(grip.kind === 'turn' ? 'grab' : cursorOf(grip.box, grip.handle));
    else {
      hover = this.#pick(page, touch.kind, touch.command)[0] ?? null;
      cursor(hover ? 'move' : 'default');
    }
    this.#show(hover, guide);
  }

  #show(hover: string | null, guide: Marks['guide']): void {
    const near = guide && `${guide.axis}${guide.index}`;
    if (hover === this.#hover && near === this.#near) return;
    this.#hover = hover;
    this.#near = near;
    this.#host.mark({ ...NO_MARKS, hover, guide });
  }

  /** The ruler under the pointer, by the guide that comes out of it. */
  #ruler({ x, y }: Touch): Axis | 'corner' | null {
    const wide = this.#host.rulers();
    if (x < wide && y < wide) return 'corner';
    return x < wide ? 'x' : y < wide ? 'y' : null;
  }

  /** The guide under the pointer. What is selected already comes first. */
  #guide(touch: Touch, page: Point): { axis: Axis; index: number } | null {
    const { editor, camera, guides } = this.#host;
    // One finger moves the view, and a line is too thin to be meant by it.
    if (!guides() || touch.kind === 'touch') return null;
    const { doc, selection } = editor.view;
    const reach = 4 / camera().scale;
    let best: { axis: Axis; index: number; far: number } | null = null;
    for (const axis of ['x', 'y'] as const) {
      for (const [index, at] of guidesOf(doc, axis).entries()) {
        const far = Math.abs(at - page[axis]);
        if (far <= reach && (!best || far < best.far)) best = { axis, index, far };
      }
    }
    if (!best) return null;
    if (this.#pick(page, touch.kind, false).some((id) => selection.includes(id))) return null;
    return { axis: best.axis, index: best.index };
  }

  /** Objects under the pointer that can be selected, front to back. */
  #pick({ x, y }: Point, kind: string, deep: boolean): string[] {
    const { editor, camera } = this.#host;
    const { doc, shown, inside } = editor.view;
    const reach = (kind === 'touch' ? 10 : 3) / camera().scale;
    const exact = under(doc, shown, x, y, 0);
    const found = exact.length ? exact : under(doc, shown, x, y, reach);
    return deep ? found : [...new Set(found.map((id) => selectable(doc, id, inside)))];
  }

  #grip(touch: Touch) {
    const { editor, camera } = this.#host;
    const hold = holdOf(editor);
    if (!hold) return null;
    const view = camera();
    const { grips, turn } = gripsOf(hold.box, hold.handles, view.scale);
    const away = (point: Point) =>
      Math.hypot(point.x * view.scale + view.x - touch.x, point.y * view.scale + view.y - touch.y);
    const reach = touch.kind === 'touch' ? 22 : 8;
    if (away(turn) <= reach) return { ...hold, kind: 'turn' as const };
    // On a small object the handles lie close together, and its middle stays free to be moved.
    let best: { handle: Handle; far: number } | null = null;
    for (const grip of grips) {
      const far = away(grip);
      if (far <= reach && (!best || far < best.far)) best = { handle: grip.handle, far };
    }
    if (!best) return null;
    const tiny = Math.max(hold.box.width, hold.box.height) * view.scale < reach * 2.5;
    if (tiny && best.far > reach / 2) return null;
    return { ...hold, kind: 'pull' as const, handle: best.handle };
  }

  #begin(touch: Touch, time: number): Work | null {
    const { editor, camera, tool } = this.#host;
    const now = tool();
    const page = toPage(camera(), touch.x, touch.y);
    const ruler = touch.button === 0 ? this.#ruler(touch) : null;
    if (ruler) return ruler === 'corner' ? null : this.#guiding(ruler, null);
    if (now === 'pan' || touch.button === 1) return this.#pan(touch);
    if (now !== 'select') return this.#drawing(now, page);
    const grip = this.#grip(touch);
    if (grip?.kind === 'turn') return this.#turning(page);
    if (grip) return this.#pulling(page, grip.handle);
    const guide = this.#guide(touch, page);
    if (guide) return this.#guiding(guide.axis, guide.index);

    const found = this.#pick(page, touch.kind, touch.command);
    const [top] = found;
    const { selection } = editor.view;
    const again =
      this.#last !== null &&
      time - this.#last.time < 400 &&
      Math.hypot(touch.x - this.#last.x, touch.y - this.#last.y) < 12;
    this.#last = { time, id: top ?? null, x: touch.x, y: touch.y };
    // Going in waits for the pointer to come up, so a quick second press can still drag.
    const enter =
      again && top !== undefined
        ? () => {
            this.#last = null;
            this.#host.enter(top, this.#pick(page, touch.kind, true)[0] ?? top);
          }
        : undefined;
    const chosen = found.find((id) => selection.includes(id));
    if (touch.kind === 'touch') {
      // One finger moves what is selected already. Anywhere else it moves the view.
      const click = enter ?? (() => this.#click(top, touch));
      return chosen === undefined ? this.#pan(touch, click) : this.#moving(page, click);
    }
    if (top === undefined) return this.#marquee(page, touch);
    if (touch.shift) {
      const next = selection.includes(top)
        ? selection.filter((id) => id !== top)
        : [...selection, top];
      editor.select(next);
      return selection.includes(top) ? null : this.#moving(page);
    }
    if (chosen === undefined) {
      editor.select([top]);
      return this.#moving(page, enter);
    }
    // What is selected can be dragged from behind something else. A mere click takes the front one.
    return this.#moving(page, enter ?? (() => this.#click(top, touch)));
  }

  #click(top: string | undefined, { shift }: Touch): void {
    const { editor } = this.#host;
    const { selection } = editor.view;
    if (top === undefined) editor.select([]);
    else if (!shift) editor.select([top]);
    else if (!selection.includes(top)) editor.select([...selection, top]);
  }

  #pan(from: Touch, click?: () => void): Work {
    const { camera, setCamera, cursor } = this.#host;
    const start = camera();
    let went = false;
    return {
      move: (now) => {
        went = true;
        cursor('grabbing');
        setCamera(panned(start, now.x - from.x, now.y - from.y));
      },
      end: () => {
        if (!went) click?.();
      },
      cancel: () => {},
    };
  }

  #moving(from: Point, click?: (() => void) | undefined): Work {
    const { editor, camera, mark, snapTo, length } = this.#host;
    const { doc, shown, selection } = editor.view;
    const ids = selection.filter((id) => !isHeld(doc, id));
    const start = boundsOfAll(act.seen(doc, shown, ids));
    const to = snapTo();
    let lines = to && linesOf(doc, shown, idsIn(doc, ids), to);
    let gesture: Gesture | null = null;
    let copied: { doc: Doc; ids: readonly string[] } | null = null;
    return {
      move: (now, page) => {
        if (!start) return;
        const alt = now.alt || (copied !== null && gesture !== null);
        if (!gesture) {
          gesture = editor.gesture(alt ? 'Duplicate' : 'Move');
          if (alt) {
            copied = act.duplicate(doc, shown, ids, 0);
            // The originals stay, so the copies can line up with them.
            lines = to && linesOf(doc, shown, new Set(), to);
          }
        }
        let [dx, dy] = [page.x - from.x, page.y - from.y];
        if (now.shift) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        const reach = 6 / camera().scale;
        const box: Edges = {
          ...{ left: start.left + dx, right: start.right + dx },
          ...{ top: start.top + dy, bottom: start.bottom + dy },
        };
        const snapped = lines && !now.command ? snapBox(box, lines, reach) : null;
        const fixed = { x: now.shift && dx === 0, y: now.shift && dy === 0 };
        if (snapped) {
          if (!fixed.x) dx += snapped.dx;
          if (!fixed.y) dy += snapped.dy;
        }
        if (copied) {
          const { doc: with_, ids: copies } = copied;
          gesture.to((_, seen) =>
            copies.reduce(
              (next, id) => act.move(next, { ...seen, objects: new Map() }, [id], dx, dy),
              with_,
            ),
          );
          editor.select(copies);
        } else gesture.to((base, seen) => act.move(base, seen, ids, dx, dy));
        mark({
          ...NO_MARKS,
          busy: true,
          lines: snapped?.lines.filter(({ axis }) => !fixed[axis]) ?? [],
          gaps: snapped?.gaps.filter(({ axis }) => !fixed[axis]) ?? [],
          note: { x: now.x, y: now.y, text: `${length(dx)}, ${length(dy)}` },
        });
      },
      end: () => {
        if (gesture) gesture.end();
        else click?.();
      },
      cancel: () => {
        gesture?.cancel();
        if (copied) editor.select(ids);
      },
    };
  }

  #pulling(from: Point, handle: Handle): Work | null {
    const { editor, camera, mark, snapTo, length } = this.#host;
    const hold = holdOf(editor);
    if (!hold) return null;
    const { ids, box, even } = hold;
    const { doc, shown } = editor;
    const to = snapTo();
    const lines = to && linesOf(doc, shown, idsIn(doc, ids), to);
    const gesture = editor.gesture('Resize');
    const several = ids.length > 1 || !shown.objects.has(ids[0] as string);
    return {
      move: (now, page) => {
        const how = { even: several || even !== now.shift, centred: now.alt };
        const snap = lines && !now.command ? { lines, reach: 6 / camera().scale } : null;
        const pull = pullTo(box, handle, page.x - from.x, page.y - from.y, how, snap);
        gesture.to((base, seen) => act.resize(base, seen, ids, handle, pull.place));
        const after = act.boxOf(editor.doc, editor.shown, ids) ?? pull.place;
        mark({
          ...{ ...NO_MARKS, busy: true, lines: pull.lines },
          note: { x: now.x, y: now.y, text: `${length(after.width)} × ${length(after.height)}` },
        });
      },
      end: () => gesture.end(),
      cancel: () => gesture.cancel(),
    };
  }

  #turning(from: Point): Work | null {
    const { editor, mark } = this.#host;
    const hold = holdOf(editor);
    if (!hold) return null;
    const { ids, box } = hold;
    const gesture = editor.gesture('Turn');
    return {
      move: (now, page) => {
        const by = turnTo(box, from, page, { steps: now.shift, snap: !now.command });
        gesture.to((base, seen) => act.turn(base, seen, ids, by));
        const text = `${Math.round((box.turn + by) * 10) / 10}°`;
        mark({ ...NO_MARKS, busy: true, note: { x: now.x, y: now.y, text } });
      },
      end: () => gesture.end(),
      cancel: () => gesture.cancel(),
    };
  }

  /** Moves a guide, or a new one out of a ruler. One that goes back into a ruler is gone. */
  #guiding(axis: Axis, old: number | null): Work {
    const { editor, camera, mark, snapTo, length, guiding } = this.#host;
    const { doc, shown } = editor;
    const to = snapTo();
    const lines = to && linesOf(doc, shown, new Set(), { ...to, guides: false })[axis];
    const { unit } = doc.page;
    let gesture: Gesture | null = null;
    return {
      move: (now, page) => {
        if (!gesture) {
          if (old === null) guiding();
          gesture = editor.gesture(old === null ? 'Add guide' : 'Move guide');
        }
        const away = now[axis] < this.#host.rulers();
        const reach = 6 / camera().scale;
        // Whole steps of the unit with Shift, tenths without, so that its place is easy to read.
        const step = nudgeOf(unit) * (now.shift ? 1 : 0.1);
        const even = Number((Math.round(page[axis] / step) * step).toFixed(6));
        const near = lines && !now.command ? snapEdge(page[axis], lines, reach) : page[axis];
        const at = near === page[axis] ? even : near;
        const index = old ?? guidesOf(doc, axis).length;
        gesture.to((base) => {
          if (away) return old === null ? base : dropGuide(base, axis, old);
          return old === null ? addGuide(base, axis, at) : moveGuide(base, axis, old, at);
        });
        mark({
          ...{ ...NO_MARKS, busy: true, guide: away ? null : { axis, index } },
          lines: lines && !away ? linesAt(at, lines, axis) : [],
          note: { x: now.x, y: now.y, text: away ? 'Remove' : length(at) },
        });
      },
      end: () => gesture?.end(),
      cancel: () => gesture?.cancel(),
    };
  }

  #marquee(from: Point, touch: Touch): Work {
    const { editor, mark } = this.#host;
    const { doc, shown, selection, inside } = editor.view;
    const before = touch.shift ? selection : [];
    let went = false;
    return {
      move: (_, page) => {
        went = true;
        const area = areaOf(from, page);
        editor.select([...before, ...touched(doc, shown, area, inside)]);
        mark({ ...NO_MARKS, area, busy: true });
      },
      end: () => {
        if (!went && !touch.shift) editor.select([], null);
      },
      cancel: () => editor.select(selection),
    };
  }

  #drawing(tool: Drawable, from: Point): Work {
    const { draw, mark, length } = this.#host;
    let to = from;
    return {
      move: (now, page) => {
        to = page;
        if (now.shift && tool === 'line') {
          // In steps of 45 degrees.
          const far = Math.hypot(page.x - from.x, page.y - from.y);
          const step = Math.PI / 4;
          const angle = Math.round(Math.atan2(page.y - from.y, page.x - from.x) / step) * step;
          to = { x: from.x + far * Math.cos(angle), y: from.y + far * Math.sin(angle) };
        } else if (now.shift) {
          const side = Math.max(Math.abs(page.x - from.x), Math.abs(page.y - from.y));
          to = {
            x: from.x + side * Math.sign(page.x - from.x || 1),
            y: from.y + side * Math.sign(page.y - from.y || 1),
          };
        }
        const area = areaOf(from, to);
        const line = tool === 'line' ? { from, to } : null;
        const text = line
          ? length(Math.hypot(to.x - from.x, to.y - from.y))
          : `${length(area.right - area.left)} × ${length(area.bottom - area.top)}`;
        mark({
          ...{ ...NO_MARKS, busy: true, line, area: line ? null : area },
          note: { x: now.x, y: now.y, text },
        });
      },
      end: () => draw(tool, from, to),
      cancel: () => {},
    };
  }

  #startPinch(): void {
    const [a, b] = [...this.#down.values()] as [Touch, Touch];
    this.#pinch = {
      apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      camera: this.#host.camera(),
    };
  }

  #movePinch(): void {
    const [a, b] = [...this.#down.values()];
    if (!this.#pinch || !a || !b) return;
    const { apart, x, y, camera } = this.#pinch;
    const [cx, cy] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    const scale = (camera.scale * Math.hypot(a.x - b.x, a.y - b.y)) / apart;
    this.#host.setCamera(panned(zoomed(camera, scale, x, y), cx - x, cy - y));
  }
}

export const areaOf = (a: Point, b: Point): Edges => ({
  ...{ left: Math.min(a.x, b.x), right: Math.max(a.x, b.x) },
  ...{ top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) },
});

const idsIn = (doc: Doc, ids: readonly string[]) =>
  new Set(
    leavesIn(doc, ids)
      .map(({ id }) => id)
      .filter((id) => find(doc, id)),
  );
