import type { Layer, LineLayer } from '../../src/art/geometry.ts';
import { BLENDS, TEXTURES } from '../../src/doc/types.ts';
import type { Raster } from '../../src/output/rasters.ts';
import { matrixOf } from '../../src/scene/matrix.ts';
import { shapeOutline } from '../../src/scene/outline.ts';
import type {
  ArtNode,
  BranchNode,
  Fill,
  GradientFill,
  Ink,
  PathNode,
  PictureNode,
  Scene,
  SceneNode,
  TextureNode,
} from '../../src/scene/types.ts';

/** Small scenes, each made of what one of the outputs is likely to draw differently. */

const SIDE = 100;
const place = (x: number, y: number, width: number, height: number, turn = 0, flipX = false) =>
  matrixOf({ x, y, width, height, turn, flipX, flipY: false });
const solid = (hex: string, alpha = 1): Fill => ({ type: 'solid', hex, alpha });

const gradient = (
  type: 'linear' | 'radial',
  matrix: GradientFill['matrix'],
  ...stops: [number, string, number][]
): GradientFill => ({
  type,
  matrix,
  stops: stops.map(([at, hex, alpha]) => ({ at, hex, alpha })),
});

type ShapeName = 'rect' | 'ellipse' | 'star' | 'line' | 'arc';
const path = (
  shape: ShapeName,
  [x, y, width, height, turn = 0]: readonly number[],
  change: Partial<PathNode>,
): PathNode => {
  const object = { shape, points: 5, inner: shape === 'arc' ? 250 : 0.3, corner: 0 };
  const outline = shapeOutline(object as never, width as number, height as number);
  return {
    ...{ kind: 'path', id: shape, name: `${shape} <"&'> é`, outline, evenOdd: false },
    matrix: place(x as number, y as number, width as number, height as number, turn),
    ...{ fill: null, stroke: null, alpha: 1, blend: 'normal' },
    ...change,
  };
};

const branch = (children: SceneNode[], change: Partial<BranchNode> = {}): BranchNode => ({
  ...{ kind: 'branch', id: 'branch', name: 'Branch', alpha: 1, blend: 'normal', mask: null },
  children,
  ...change,
});

/** Crossing lines of several widths, in a frame of 300 by 300 artwork units. */
function lines(ink: number, tilt: number, smooth = true): LineLayer {
  const count = 14;
  const points: number[] = [];
  const starts = [0];
  const widths: number[] = [];
  for (let i = 0; i < count; i++) {
    for (let step = 0; step <= 12; step++) {
      const x = -20 + (step / 12) * 340;
      points.push(x, (i / count) * 330 + Math.sin(step * 1.3 + i) * 24 + (x - 150) * tilt);
    }
    starts.push(points.length / 2);
    widths.push(2 + (i % 5) * 3);
  }
  return {
    ...{ kind: 'lines', ink, smooth, closed: false },
    points: Float32Array.from(points),
    starts: Uint32Array.from(starts),
    widths: Float32Array.from(widths),
    times: new Float32Array(count),
  };
}

const dots = (ink: number): Layer => {
  const points: number[] = [];
  const radii: number[] = [];
  for (let i = 0; i < 90; i++) {
    points.push((i % 10) * 33 + 2, Math.floor(i / 10) * 37 + 2);
    radii.push(2 + (i % 7) * 3);
  }
  return {
    ...{ kind: 'dots', ink },
    points: Float32Array.from(points),
    radii: Float32Array.from(radii),
    times: new Float32Array(90),
  };
};

const rings = (ink: number): Layer => {
  const points: number[] = [];
  const starts = [0];
  for (let ring = 0; ring < 6; ring++) {
    for (let i = 0; i < 40; i++) {
      const angle = (i / 40) * Math.PI * 2;
      const reach = 25 + ring * 25;
      points.push(150 + Math.cos(angle) * reach, 150 + Math.sin(angle) * reach);
    }
    starts.push(points.length / 2);
  }
  return {
    ...{ kind: 'shapes', ink, smooth: true, compound: true },
    points: Float32Array.from(points),
    starts: Uint32Array.from(starts),
    times: new Float32Array(6),
  };
};

const ink = (layer: Layer, hex: string, change: Partial<Ink> = {}): Ink => ({
  ...{ layer, hex, alpha: 1, blend: 'normal', dx: 0, dy: 0 },
  ...change,
});

const art = (
  [x, y, width, height, turn = 0]: readonly number[],
  inks: Ink[],
  flip = false,
): ArtNode => {
  const [a, b, c, d, e, f] = place(
    x as number,
    y as number,
    width as number,
    height as number,
    turn,
    flip,
  );
  const [sx, sy] = [(width as number) / 300, (height as number) / 300];
  return {
    ...{ kind: 'art', id: 'art', name: 'Artwork' },
    matrix: [a * sx, b * sx, c * sy, d * sy, e, f],
    frame: { x: 0, y: 0, width: 300, height: 300 },
    inks,
  };
};

const picture = (
  [x, y, width, height, turn = 0]: readonly number[],
  treatment: PictureNode['treatment'],
  change: Partial<PictureNode> = {},
): PictureNode => ({
  ...{ kind: 'picture', id: 'picture', name: 'Picture', asset: 'test', treatment },
  matrix: place(x as number, y as number, width as number, height as number, turn),
  ...{ width: width as number, height: height as number, hex: '#1c3f94', alpha: 1 },
  // Larger than its frame, and not in the middle.
  picture: { x: -4, y: -2, width: (width as number) * 1.4, height: (height as number) * 1.2 },
  blend: 'normal',
  ...change,
});

/** A smooth picture with a hard edge and a corner that fades away. */
export function testPicture(): Raster {
  const [width, height] = [280, 240];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inside = Math.hypot(x - 130, y - 110) < 70;
      const fade = Math.min(1, Math.hypot(x, y) / 120);
      const colour = inside ? [230, 60 + x / 2, 40] : [(x / width) * 255, (y / height) * 255, 190];
      data.set([...colour, fade * 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

const scene = (nodes: SceneNode[], ground: Fill | null = solid('#f3ead8')): Scene => ({
  ...{ title: 'Test <"&\'> é', width: SIDE, height: SIDE, bleed: 0, ground, nodes },
});

const across: GradientFill['matrix'] = [SIDE, 0, 0, SIDE, 0, 0];
const rainbow = gradient(
  'linear',
  across,
  [0, '#e03020', 1],
  [0.4, '#ffd000', 1],
  [0.7, '#20a060', 1],
  [1, '#2040c0', 1],
);

export const SCENES: Record<string, () => Scene> = {
  'turned artwork, inks that mix, see-through, off register': () =>
    scene([
      art(
        [50, 48, 70, 50, 28],
        [
          ink(lines(0, 0.2), '#d83a2b', { blend: 'multiply' }),
          ink(lines(1, -0.5), '#1c6fb0', { blend: 'multiply', alpha: 0.6, dx: 9, dy: -6 }),
          ink(lines(2, 0.9, false), '#111111', { alpha: 0.4 }),
        ],
        true,
      ),
    ]),
  'holes, dots and light inks on dark paper': () =>
    scene(
      [
        art(
          [50, 50, 84, 84],
          [
            ink(rings(0), '#d0a030', { blend: 'screen' }),
            ink(dots(1), '#3080d0', { blend: 'screen', alpha: 0.7 }),
            ink(lines(2, 0.4), '#f04060', { blend: 'difference' }),
          ],
        ),
      ],
      solid('#141a2a'),
    ),
  'a soft mask with opacity and a blend': () =>
    scene([
      branch(
        [
          path('rect', [50, 50, 90, 90], { fill: solid('#ffb000') }),
          art([50, 50, 90, 90], [ink(lines(0, 0.3), '#1c6fb0', { blend: 'multiply' })]),
        ],
        {
          ...{ alpha: 0.7, blend: 'multiply' },
          mask: [
            path('ellipse', [40, 45, 60, 50, 20], { fill: solid('#000000', 0.5) }),
            path('arc', [60, 60, 50, 50], {
              stroke: { fill: solid('#123456'), width: 9, dash: [], cap: 'round' },
            }),
          ],
        },
      ),
    ]),
  'artwork inside an outline, mixing only with itself': () => {
    const star = path('star', [50, 52, 90, 88, 12], { fill: solid('#ff0000') });
    const inks = [
      ink(lines(0, 0.3), '#1c6fb0', { blend: 'multiply' }),
      ink(lines(1, -0.4), '#e0b020', { blend: 'multiply' }),
    ];
    return scene([branch([art([50, 50, 90, 90], inks)], { mask: [star] })], solid('#c0d0c0'));
  },
  'an outline as a plain cut': () => {
    const star = path('star', [50, 52, 90, 88, 12], { fill: solid('#ff0000') });
    return scene([branch([path('rect', [50, 50, 100, 100], { fill: rainbow })], { mask: [star] })]);
  },
  'a group that keeps its blends to itself': () =>
    scene(
      [
        branch([
          path('rect', [40, 40, 50, 50], { fill: solid('#e04030'), blend: 'multiply' }),
          path('ellipse', [60, 60, 50, 50], { fill: solid('#30a0e0'), blend: 'multiply' }),
        ]),
      ],
      solid('#80c060'),
    ),
  'gradients as fills': () =>
    scene([
      path('rect', [30, 30, 45, 40, 25], {
        fill: gradient('linear', [30, 20, -20, 30, 5, 8], [0, '#e03020', 1], [1, '#2040c0', 0.1]),
      }),
      path('ellipse', [66, 62, 60, 34, -30], {
        fill: gradient(
          'radial',
          [30, 0, 0, 17, 30, 17],
          [0.2, '#ffe000', 1],
          [0.6, '#c02080', 0.8],
          [1, '#2040c0', 0],
        ),
        ...{ alpha: 0.8, blend: 'multiply' },
      }),
    ]),
  'gradients as strokes': () =>
    scene([
      path('star', [32, 36, 50, 50, 10], {
        stroke: { fill: rainbow, width: 3, dash: [9, 5], cap: 'butt' },
      }),
      path('ellipse', [62, 62, 56, 34, 35], {
        ...{ alpha: 0.7, blend: 'multiply' },
        stroke: {
          fill: gradient(
            'radial',
            [28, 0, 0, 17, 28, 17],
            [0.5, '#e03020', 1],
            [1, '#2040c0', 0.3],
          ),
          ...{ width: 8, dash: [], cap: 'butt' },
        },
      }),
    ]),
  'a stroked star, filled and seen through': () => {
    const star = path('star', [50, 50, 80, 80], {
      fill: solid('#e0a020'),
      stroke: { fill: solid('#102040'), width: 5, dash: [], cap: 'butt' },
    });
    return scene([
      path('line', [50, 50, 90, 10, 40], {
        stroke: { fill: solid('#c02020'), width: 6, dash: [12, 10], cap: 'round' },
      }),
      branch([star], { alpha: 0.55, blend: 'hard-light' }),
    ]);
  },
  'pictures in every treatment': () =>
    scene([
      picture([22, 24, 36, 34, 8], 'none'),
      picture([66, 22, 36, 34], 'grey', { alpha: 0.8 }),
      picture([24, 62, 36, 30], 'duotone', { blend: 'multiply' }),
      picture([74, 58, 38, 34, -12], 'halftone'),
      picture([30, 88, 40, 18], 'dither'),
      branch([path('rect', [75, 87, 40, 20], { fill: solid('#208050') })], {
        mask: [picture([75, 87, 40, 20], 'none')],
      }),
    ]),
  'every texture': () =>
    scene(
      TEXTURES.map(
        (texture, i): TextureNode => ({
          ...{ kind: 'texture', id: texture, name: texture, texture, seed: 5, amount: 0.6 },
          matrix: place(18 + (i % 3) * 32, 28 + Math.floor(i / 3) * 44, 28, 40, i * 7),
          ...{ width: 28, height: 40, hex: '#30281c', alpha: 0.9, blend: 'normal' },
          grain: texture === 'screen' ? 3 : 0.8,
        }),
      ),
    ),
  'every blend over a gradient': () =>
    scene(
      BLENDS.map((blend, i) =>
        path('rect', [14 + (i % 4) * 24, 14 + Math.floor(i / 4) * 24, 21, 21], {
          fill: solid(i % 2 ? '#c86432' : '#4682dc', 0.85),
          blend,
        }),
      ),
      rainbow,
    ),
};
