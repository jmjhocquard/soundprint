/** From the page, in millimetres, to the pixels of the stage. Never part of the document. */
export interface Camera {
  /** Pixels to a millimetre. */
  scale: number;
  /** Where the top left of the sheet is. */
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** A pixel of the browser is 25.4 / 96 mm. */
export const ACTUAL_SIZE = 96 / 25.4;

const LEAST = 0.02;
const MOST = 200;

/** What stays free around a box, in pixels. */
export interface Insets {
  top: number;
  foot: number;
  /** At each side. */
  sides: number;
  /** The most that is free above it, where more would be. The rest goes to the foot. */
  hang?: number;
}

/** Shows a box of the page as large as fits. */
export function fitted(
  stage: Size,
  box: Size & { x: number; y: number },
  inset: number | Insets,
  most = MOST,
): Camera {
  const {
    top,
    foot,
    sides,
    hang = Number.POSITIVE_INFINITY,
  }: Insets = typeof inset === 'number' ? { top: inset, foot: inset, sides: inset } : inset;
  const room = (length: number, taken: number) => Math.max(40, length - taken);
  const scale = Math.min(
    most,
    Math.max(
      LEAST,
      Math.min(
        room(stage.width, sides * 2) / box.width,
        room(stage.height, top + foot) / box.height,
      ),
    ),
  );
  return {
    scale,
    x: (stage.width - box.width * scale) / 2 - box.x * scale,
    y: Math.min(hang, (top + stage.height - foot - box.height * scale) / 2) - box.y * scale,
  };
}

/** Zooms so that the point of the page under (x, y) stays there. */
export function zoomed(camera: Camera, scale: number, x: number, y: number): Camera {
  const next = Math.min(MOST, Math.max(LEAST, scale));
  const by = next / camera.scale;
  return { scale: next, x: x - (x - camera.x) * by, y: y - (y - camera.y) * by };
}

export const panned = (camera: Camera, dx: number, dy: number): Camera => ({
  ...camera,
  x: camera.x + dx,
  y: camera.y + dy,
});

/** Never lets the sheet leave the stage altogether. */
export function held(camera: Camera, stage: Size, page: Size): Camera {
  const keep = 48;
  const clamp = (at: number, length: number, room: number) =>
    Math.min(room - keep, Math.max(keep - length, at));
  return {
    ...camera,
    x: clamp(camera.x, page.width * camera.scale, stage.width),
    y: clamp(camera.y, page.height * camera.scale, stage.height),
  };
}

export const toPage = ({ scale, x, y }: Camera, px: number, py: number) => ({
  x: (px - x) / scale,
  y: (py - y) / scale,
});

const STOPS = [
  0.05, 0.1, 0.15, 0.2, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32,
];

/** The next round zoom, up or down. 1 is actual size. */
export function nextStop(scale: number, way: 1 | -1): number {
  const now = scale / ACTUAL_SIZE;
  const found =
    way > 0 ? STOPS.find((stop) => stop > now * 1.01) : STOPS.findLast((stop) => stop < now * 0.99);
  return (found ?? now) * ACTUAL_SIZE;
}
