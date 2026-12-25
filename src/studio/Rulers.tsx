import { UNITS } from '../doc/formats.ts';
import type { LengthUnit } from '../doc/types.ts';
import type { Edges } from '../editor/geometry.ts';
import type { Camera, Size } from './camera.ts';
import { RULER, ticksOf } from './ruler.ts';

interface RulersProps {
  camera: Camera;
  size: Size;
  unit: LengthUnit;
  /** What is selected, to be shown as a shadow on both rulers. */
  over: Edges | null;
}

/** Lengths along the top and the left of the stage. Guides are pulled out of them. */
export function Rulers({ camera, size, unit, over }: RulersProps) {
  const { size: millimetres } = UNITS[unit];
  const scale = camera.scale * millimetres;
  const ticks = (start: number, length: number) =>
    ticksOf((RULER - start) / scale, (length - start) / scale, scale, unit === 'in');
  const write = (at: number) => (at < 0 ? `−${-at}` : String(at));
  return (
    <svg className="rulers" width={size.width} height={size.height} aria-hidden="true">
      <rect className="ruler-back" width={size.width} height={RULER} />
      <rect className="ruler-back" width={RULER} height={size.height} />
      {over && (
        <>
          <rect
            className="ruler-over"
            x={Math.max(RULER, over.left * camera.scale + camera.x)}
            width={Math.max(
              0,
              over.right * camera.scale +
                camera.x -
                Math.max(RULER, over.left * camera.scale + camera.x),
            )}
            height={RULER}
          />
          <rect
            className="ruler-over"
            y={Math.max(RULER, over.top * camera.scale + camera.y)}
            height={Math.max(
              0,
              over.bottom * camera.scale +
                camera.y -
                Math.max(RULER, over.top * camera.scale + camera.y),
            )}
            width={RULER}
          />
        </>
      )}
      {ticks(camera.x, size.width).map(({ at, long }) => {
        const x = Math.round(at * scale + camera.x) + 0.5;
        if (x < RULER) return null;
        return (
          <g key={at}>
            <line x1={x} x2={x} y1={long ? 0 : RULER - 5} y2={RULER} />
            {long && (
              <text x={x + 3} y={10}>
                {write(at)}
              </text>
            )}
          </g>
        );
      })}
      {ticks(camera.y, size.height).map(({ at, long }) => {
        const y = Math.round(at * scale + camera.y) + 0.5;
        if (y < RULER) return null;
        return (
          <g key={at}>
            <line y1={y} y2={y} x1={long ? 0 : RULER - 5} x2={RULER} />
            {long && <text transform={`translate(10 ${y - 3}) rotate(-90)`}>{write(at)}</text>}
          </g>
        );
      })}
      <rect className="ruler-back" width={RULER} height={RULER} />
      <path
        className="ruler-edge"
        d={`M${RULER - 0.5} 0V${size.height}M0 ${RULER - 0.5}H${size.width}`}
      />
    </svg>
  );
}
