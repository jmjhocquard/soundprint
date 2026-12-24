import { type Analysis, envelope } from '../audio/analyse.ts';
import { figures } from './figures.ts';
import { barsLayout, discLayout, type LayoutInput, lineLayout } from './layouts.ts';
import type { Composition, PosterNode } from './model.ts';
import {
  LAYOUTS,
  type LayoutId,
  PALETTES,
  type PosterSettings,
  SHAPES,
  sliceCount,
} from './options.ts';
import type { Typesetter } from './typesetter.ts';

const RENDER: Record<LayoutId, (input: LayoutInput) => PosterNode[]> = {
  line: lineLayout,
  disc: discLayout,
  bars: barsLayout,
};

/** Builds a poster. The same inputs always give the same composition. */
export function compose(
  analysis: Analysis,
  fileName: string,
  settings: PosterSettings,
  type: Typesetter,
): Composition {
  const shape = pick(SHAPES, settings.shape);
  const palette = pick(PALETTES, settings.palette);
  const layout = pick(LAYOUTS, settings.layout);
  const facts = figures(analysis, fileName);
  const title = settings.title.trim();
  return {
    width: shape.width,
    height: shape.height,
    background: palette.paper,
    title: title || 'Untitled',
    description: `${layout.name} poster of ${fileName}. ${facts.duration}, ${facts.channels.toLowerCase()}. ${facts.peak}, ${facts.rms}.`,
    nodes: RENDER[layout.id]({
      width: shape.width,
      height: shape.height,
      shape: shape.id,
      title,
      palette,
      envelope: envelope(analysis, sliceCount(settings)),
      filePeak: analysis.peak,
      fileRms: analysis.rms,
      figures: facts,
      type,
    }),
  };
}

function pick<T extends { id: string }>(options: readonly T[], id: T['id']): T {
  const found = options.find((option) => option.id === id);
  if (!found) throw new RangeError(`Unknown option: ${id}`);
  return found;
}
