import {
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { seen } from '../editor/actions.ts';
import type { Editor, View } from '../editor/editor.ts';
import { boundsOfAll, type Edges } from '../editor/geometry.ts';
import type { SnapTo } from '../editor/snap.ts';
import { drawScene } from '../output/canvas.ts';
import type { Pictures } from '../output/rasters.ts';
import type { Scene } from '../scene/types.ts';
import {
  ACTUAL_SIZE,
  type Camera,
  fitted,
  held,
  type Insets,
  nextStop,
  panned,
  toPage,
  zoomed,
} from './camera.ts';
import {
  type Drawable,
  Hand,
  type Marks,
  NO_MARKS,
  type Point,
  type Tool,
  type Touch,
} from './hand.ts';
import { Neck } from './Neck.tsx';
import { Overlay } from './Overlay.tsx';
import { Rulers } from './Rulers.tsx';
import { RULER } from './ruler.ts';
import type { TapeSpot } from './throat.ts';
import { useSize } from './useSize.ts';
import { Words } from './Words.tsx';

export interface StageHandle {
  fit(): void;
  zoomBy(way: 1 | -1): void;
  zoomTo(share: number): void;
  /** Shows a part of the page as large as it fits. */
  look(box: Edges): void;
  /** Calls off what the pointer is doing. False when it does nothing. */
  cancel(): boolean;
  /** Whether a pointer is changing something right now. */
  busy(): boolean;
  /** Counts the times a pointer has moved the view. */
  moves(): number;
  /** The middle of what is seen of the page. */
  middle(): Point;
  /** Moves the view by steps. */
  pan(x: number, y: number): void;
  /** Shows a moment in motion in the place of the sheet. Null brings the sheet back. */
  show(moment: Scene | null): void;
}

export interface StageProps {
  ref?: Ref<StageHandle>;
  editor: Editor;
  view: View;
  pictures: Pictures;
  tool: Tool;
  /** For as long as this is on, a pointer moves the view, whatever the tool. */
  gliding: boolean;
  snapTo: SnapTo | null;
  /** Shows margins, grid and guides. */
  aids: boolean;
  /** Lengths along the top and the left, to pull guides out of. */
  rulers: boolean;
  /** A guide was pulled out of a ruler. */
  onGuide(): void;
  /** Whether each press adds to the selection, for those who cannot hold Shift. */
  several: boolean;
  /** Where the sound lies above, which the sheet is a piece of. Null when it does not. */
  spot: TapeSpot | null;
  /** A phone or a tablet, where the sheet gets all the room there is. */
  small: boolean;
  /** Pixels at the foot of the window that something lies over. */
  covered: number;
  /** Only the picture, without anything to work on it. */
  clean: boolean;
  length(millimetres: number): string;
  onDraw(tool: Drawable, from: Point, to: Point): void;
  onEnter(id: string, leaf: string): void;
  /** Zoom as a share of actual size. */
  onZoom(share: number): void;
  /** The text whose words are being typed. */
  writing: string | null;
  onWritten(): void;
  children?: React.ReactNode;
}

/** Around the sheet when all of it is seen. The paper of the sound comes down to its top edge. */
const INSETS: Insets = { top: 40, foot: 40, sides: 24, hang: 80 };
/** At the foot, where the line of hints stands beside the sheet and not under it. */
const FOOT = 16;
/** Pixels beside the sheet that the hints need for that. */
const HINTS = 200;
const SMALL: Insets = { top: 24, foot: 8, sides: 12, hang: 64 };
/** The least height that is worth lifting the sheet into. */
const LEAST_ABOVE = 120;
/** Around a part of it, and around the sheet in a preview. */
const INSET = 32;
/** Pixels that an arrow key moves the view by. */
const PAN = 40;

/** The sheet, and everything that is done to it with a pointer. */
export function Stage(props: StageProps) {
  const { ref, editor, view, pictures, tool, aids, clean, length, onZoom, children } = props;
  const rulers = props.rulers && !clean;
  const { doc, shown } = view;
  const { page } = doc;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useSize(root);
  /** Its left edge in the window, and what is under it there. */
  const [{ left, under }, setPlace] = useState({ left: 0, under: 0 });
  // biome-ignore lint/correctness/useExhaustiveDependencies: it moves only when it gets another size
  useLayoutEffect(() => {
    const bounds = root.current?.getBoundingClientRect();
    if (bounds) setPlace({ left: bounds.left, under: window.innerHeight - bounds.bottom });
  }, [size]);
  /** Null fits the sheet to the stage, however either of them changes. */
  const [chosen, setChosen] = useState<Camera | null>(null);
  const [marks, setMarks] = useState<Marks>(NO_MARKS);
  const [cursor, setCursor] = useState('default');
  const whole = { x: 0, y: 0, width: page.width, height: page.height };
  const around = props.small ? SMALL : INSETS;
  const ruler = rulers ? RULER : 0;
  const over = Math.max(0, props.covered - under);
  /** The sheet stays in sight above what lies over the foot, unless hardly anything is left there. */
  const lifted = size.height - over >= LEAST_ABOVE ? over : 0;
  const inset = clean
    ? Math.min(INSET, Math.min(size.width, size.height) * 0.06)
    : {
        ...around,
        top: around.top + ruler,
        foot: around.foot + lifted,
        sides: around.sides + ruler,
        // Without the sound above it, it lies in the middle.
        ...(!props.spot && { hang: undefined }),
      };
  const ready = size.width > 0 && size.height > 0;
  const low = typeof inset === 'object' && !props.small && { ...inset, foot: FOOT };
  const lower = low && fitted(size, whole, low);
  const fit = lower && lower.x >= HINTS ? lower : fitted(size, whole, inset);
  // A panel can take the room where the sheet was.
  const camera = chosen ? (ready ? held(chosen, size, page) : chosen) : fit;
  const { scale, x, y } = camera;
  /** All of the sheet is in sight, with room for a frame around it. */
  const framed =
    x >= 4 &&
    y >= 4 &&
    x + page.width * scale <= size.width - 4 &&
    y + page.height * scale <= size.height - 4;

  const place = (next: Camera) => setChosen(held(next, size, page));
  const middle = () => [size.width / 2, size.height / 2] as const;
  const moves = useRef(0);
  const now = useRef({ camera, props, place });
  useLayoutEffect(() => {
    now.current = { camera, props, place };
  });

  const [hand] = useState(
    () =>
      new Hand({
        editor,
        camera: () => now.current.camera,
        setCamera: (next) => {
          moves.current++;
          now.current.place(next);
        },
        tool: () => {
          const { clean, gliding, tool } = now.current.props;
          return clean || gliding ? 'pan' : tool;
        },
        draw: (...how) => now.current.props.onDraw(...how),
        mark: setMarks,
        snapTo: () => now.current.props.snapTo,
        rulers: () => (now.current.props.rulers && !now.current.props.clean ? RULER : 0),
        guides: () => now.current.props.aids && !now.current.props.clean,
        guiding: () => now.current.props.onGuide(),
        length: (value) => now.current.props.length(value),
        cursor: setCursor,
        enter: (...what) => now.current.props.onEnter(...what),
      }),
  );

  useImperativeHandle(ref, () => ({
    fit: () => setChosen(null),
    zoomBy: (way) => place(zoomed(camera, nextStop(camera.scale, way), ...middle())),
    zoomTo: (share) => place(zoomed(camera, share * ACTUAL_SIZE, ...middle())),
    look: ({ left, top, right, bottom }) =>
      place(
        fitted(
          size,
          { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) },
          INSET * 2,
        ),
      ),
    cancel: () => {
      const { busy } = hand;
      if (busy) hand.cancel();
      return busy;
    },
    busy: () => hand.busy,
    moves: () => moves.current,
    middle: () => {
      const [from, to] = [toPage(camera, 0, 0), toPage(camera, size.width, size.height)];
      const between = (low: number, high: number, whole: number) =>
        low < whole && high > 0 ? (Math.max(0, low) + Math.min(whole, high)) / 2 : whole / 2;
      return { x: between(from.x, to.x, page.width), y: between(from.y, to.y, page.height) };
    },
    pan: (dx, dy) => place(panned(camera, -dx * PAN, -dy * PAN)),
    show: (scene) => {
      moment.current = scene;
      paint();
    },
  }));

  const zoom = camera.scale / ACTUAL_SIZE;
  const tell = useEffectEvent(onZoom);
  useEffect(() => {
    if (ready) tell(zoom);
  }, [zoom, ready]);

  /** What moves on the sheet at the moment. */
  const moment = useRef<Scene | null>(null);
  const frame = useRef(0);
  const paint = useEffectEvent(() => {
    if (!ready || frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (canvas.current) draw(canvas.current);
    });
  });
  const draw = useEffectEvent((element: HTMLCanvasElement) => {
    const scene = moment.current ?? shown.scene;
    const density = Math.min(3, window.devicePixelRatio || 1);
    const [width, height] = [size.width * density, size.height * density].map(Math.round) as [
      number,
      number,
    ];
    if (element.width !== width) element.width = width;
    if (element.height !== height) element.height = height;
    const context = element.getContext('2d');
    if (!context) return;
    const k = scale * density;
    const bleed = clean ? 0 : scene.bleed;
    const { width: w, height: h } = scene;
    context.clearRect(0, 0, width, height);
    context.save();
    context.beginPath();
    // The sheet ends on whole pixels, so that its edge is sharp.
    const [left, top] = [(x - bleed * scale) * density, (y - bleed * scale) * density].map(
      Math.round,
    ) as [number, number];
    const right = Math.round((x + (w + bleed) * scale) * density);
    const bottom = Math.round((y + (h + bleed) * scale) * density);
    context.rect(left, top, right - left, bottom - top);
    context.clip();
    const view = [k, 0, 0, k, x * density, y * density] as const;
    drawScene(context, scene, view, { ground: true, pictures });
    context.restore();
    element.dataset.drawn = 'true';
  });
  const drawn = useRef(size);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each of these changes what is seen
  useLayoutEffect(() => {
    // In another size the drawing there is would be shown stretched until the next frame.
    if (drawn.current !== size && canvas.current && ready) {
      drawn.current = size;
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      draw(canvas.current);
    } else paint();
  }, [shown.scene, scale, x, y, size, ready, clean, pictures]);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  const wheel = useEffectEvent((event: WheelEvent) => {
    event.preventDefault();
    const bounds = root.current?.getBoundingClientRect();
    if (!bounds || hand.busy) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
    if (event.ctrlKey || event.metaKey) {
      // A pinch on a trackpad sends small steps, a wheel large ones.
      const by = Math.exp(-Math.max(-60, Math.min(60, event.deltaY * unit)) * 0.01);
      const [px, py] = [event.clientX - bounds.left, event.clientY - bounds.top];
      place(zoomed(camera, camera.scale * by, px, py));
    } else {
      const [dx, dy] =
        event.shiftKey && !event.deltaX ? [event.deltaY, 0] : [event.deltaX, event.deltaY];
      place(panned(camera, -dx * unit, -dy * unit));
    }
  });
  useEffect(() => {
    const element = root.current;
    // React listens to wheels without being able to stop the page from zooming.
    const listener = (event: WheelEvent) => wheel(event);
    element?.addEventListener('wheel', listener, { passive: false });
    return () => element?.removeEventListener('wheel', listener);
  }, []);

  const touch = (event: ReactPointerEvent): Touch => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      ...{ id: event.pointerId, kind: event.pointerType, button: event.button },
      ...{ x: event.clientX - bounds.left, y: event.clientY - bounds.top },
      ...{ shift: event.shiftKey, alt: event.altKey, command: event.ctrlKey || event.metaKey },
    };
  };

  /** False once a key was pressed: a menu that a key opens is about what is selected. */
  const pointed = useRef(false);
  return (
    // Its keys are its own, like those of a drawing program. Without this role a screen
    // reader would keep the arrows and the letters to itself.
    <div
      ref={root}
      className="desk-stage"
      data-keys
      role="application"
      aria-roledescription="canvas"
      aria-label="Sheet"
      aria-describedby="stage-says stage-help"
      onKeyDownCapture={() => {
        pointed.current = false;
      }}
      onPointerDownCapture={() => {
        pointed.current = true;
      }}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: arrow keys move what is selected
      tabIndex={0}
      data-busy={marks.busy || undefined}
      data-whole={framed || undefined}
      data-beside={camera.x >= HINTS || undefined}
      style={{ cursor, '--beside': `${Math.round(camera.x)}px` } as React.CSSProperties}
      onPointerDown={(event) => {
        if (event.target instanceof Element && event.target.closest('[data-over]')) return;
        event.currentTarget.focus({ preventScroll: true });
        // Marked words elsewhere would be what the next Copy takes.
        document.getSelection()?.removeAllRanges();
        // The middle button would start the browser's own scrolling.
        if (event.button === 1) event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const now = touch(event);
        hand.down({ ...now, shift: now.shift || props.several }, event.timeStamp);
      }}
      onMouseDown={(event) => {
        // The browser would take the focus back from the words that a double click opens.
        if (event.target instanceof Element && event.target.closest('[data-over]')) return;
        event.preventDefault();
      }}
      onPointerMove={(event) => {
        // A button let go over another window is never heard of here.
        if (event.pointerType === 'mouse' && event.buttons === 0) hand.up(touch(event));
        hand.move(touch(event));
      }}
      onPointerUp={(event) => hand.up(touch(event))}
      onPointerCancel={(event) => hand.cancel(event.pointerId)}
      onPointerLeave={() => hand.leave()}
      onContextMenu={(event) => {
        if (clean) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (event.target instanceof Element && event.target.closest('[data-over]')) {
          // Words have the browser's own menu, with its dictionary.
          event.stopPropagation();
          return;
        }
        if (!pointed.current) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        hand.aim(event.clientX - bounds.left, event.clientY - bounds.top);
      }}
    >
      <p id="stage-help" className="unseen">
        Arrow keys move what is selected. Enter edits it, Escape lets go of it. With a tool such as
        Text or Artwork, Enter adds one. All objects are listed under Layers.
      </p>
      {ready && (
        <div
          className="desk-sheet"
          style={{
            transform: `translate(${camera.x}px, ${camera.y}px)`,
            width: page.width * camera.scale,
            height: page.height * camera.scale,
          }}
        />
      )}
      {ready && !clean && props.spot && (
        <Neck
          spot={props.spot}
          range={doc.range}
          stage={left}
          sheet={{
            x: camera.x - shown.scene.bleed * scale,
            y: camera.y - shown.scene.bleed * scale,
            width: (page.width + shown.scene.bleed * 2) * scale,
          }}
        />
      )}
      <canvas
        ref={canvas}
        id="stage-says"
        className="desk-canvas"
        role="img"
        aria-label={describe(view)}
        style={{ width: size.width, height: size.height }}
      />
      {ready && !clean && (
        <Overlay
          view={view}
          camera={camera}
          size={size}
          marks={marks}
          aids={aids}
          editing={tool !== 'pan'}
          editor={editor}
          length={length}
        />
      )}
      {ready && rulers && (
        <Rulers
          {...{ camera, size, unit: page.unit }}
          over={boundsOfAll(seen(doc, shown, view.selection))}
        />
      )}
      {ready && props.writing !== null && (
        <Words
          key={props.writing}
          {...{ id: props.writing, editor, view, camera, size }}
          onDone={props.onWritten}
        />
      )}
      {children}
    </div>
  );
}

const LIST = new Intl.ListFormat('en');

/** What is on the sheet, for people who cannot see it. */
function describe({ doc, shown }: View): string {
  const words = [...shown.blocks.values()]
    .map(({ lines }) =>
      lines
        .map(({ text }) => text)
        .join(' ')
        .trim(),
    )
    .filter(Boolean);
  const count = (wanted: string, one: string, many: string) => {
    const { length } = [...shown.objects.values()].filter(
      ({ kind, hidden }) => kind === wanted && !hidden,
    );
    return length === 1 ? one : length ? `${length} ${many}` : null;
  };
  const parts = [
    count('art', 'an artwork', 'artworks'),
    count('shape', 'a shape', 'shapes'),
    count('image', 'a picture', 'pictures'),
    count('texture', 'a texture', 'textures'),
    words.length ? `the words ${words.slice(0, 6).join(', ')}` : null,
  ].filter(Boolean);
  return `${doc.name || 'Untitled sheet'}${parts.length ? `: ${LIST.format(parts as string[])}` : ''}.`;
}
