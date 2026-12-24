import { memo } from 'react';
import { type Composition, FALLBACK_FONTS, type PosterNode } from '../poster/model.ts';

interface Props {
  poster: Composition;
  /** Thumbnails are decorative, because the control around them has a name. */
  decorative?: boolean;
}

/** Shows a composition on screen. The exporters read the same node list. */
export const PosterSvg = memo(function PosterSvg({ poster, decorative = false }: Props) {
  return (
    <svg
      className="poster"
      viewBox={`0 0 ${poster.width} ${poster.height}`}
      role="img"
      aria-label={`${poster.title}. ${poster.description}`}
      aria-hidden={decorative || undefined}
    >
      <rect width={poster.width} height={poster.height} fill={poster.background} />
      {poster.nodes.map((node, index) => (
        // The list is rebuilt whole for each poster, so position is its identity.
        // biome-ignore lint/suspicious/noArrayIndexKey: nodes have no other identity
        <Shape key={index} node={node} />
      ))}
    </svg>
  );
});

function Shape({ node }: { node: PosterNode }) {
  if (node.kind === 'path') return <path d={node.d} fill={node.fill} />;
  if (node.kind === 'rect') {
    const { x, y, width, height, fill } = node;
    return <rect x={x} y={y} width={width} height={height} fill={fill} />;
  }
  return (
    <text
      transform={`matrix(${node.matrix.join(' ')})`}
      fontFamily={FALLBACK_FONTS[node.face].family}
      fontWeight={FALLBACK_FONTS[node.face].weight}
      fontSize={node.size}
      textLength={node.width}
      lengthAdjust="spacingAndGlyphs"
      fill={node.fill}
    >
      {node.text}
    </text>
  );
}
