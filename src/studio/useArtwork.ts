import { useEffect, useMemo, useRef, useState } from 'react';
import type { ArtRequest } from '../art/generate.ts';
import type { Layer } from '../art/geometry.ts';
import { threeInks } from '../art/inks.ts';
import { compose } from '../sheet/compose.ts';
import type { Layout, Sheet } from '../sheet/model.ts';
import type { Settings } from '../sheet/options.ts';
import type { Typesetter } from '../sheet/typesetter.ts';
import type { Drawing } from './drawing.ts';
import type { Source } from './sources.ts';

export function requestFor(settings: Settings, layout: Layout): ArtRequest {
  const { family, form, params, inks, reading, seed, range } = settings;
  const unit = Math.min(layout.width, layout.height) / 1000;
  return {
    family,
    form,
    params,
    inks: threeInks(inks),
    reading,
    seed,
    range,
    box: layout.art,
    unit,
  };
}

interface Drawn {
  key: string;
  layout: Layout;
  layers: Layer[];
}

/**
 * The finished sheet for these settings. Words and colours apply at once.
 * While new marks are being drawn, the newest finished sheet stays up, so the
 * artwork keeps moving during a drag even when it is slow to draw.
 */
export function useArtwork(
  drawing: Drawing | null,
  source: Source | null,
  settings: Settings,
  type: Typesetter | null,
): { sheet: Sheet | null; current: boolean; failed: boolean } {
  const layout = useMemo(
    () => (source && type ? compose(settings, source.map, source.name, type) : null),
    [settings, source, type],
  );
  const request = layout ? requestFor(settings, layout) : null;
  const key = source && request ? `${source.id} ${JSON.stringify(request)}` : null;
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const latest = useRef({ request, layout, key, sound: source?.id });
  latest.current = { request, layout, key, sound: source?.id };

  useEffect(() => {
    const { request, layout } = latest.current;
    if (!drawing || !source || !key || !request || !layout) return;
    // Jobs finish in the order they were sent, so a later result is never an older one.
    drawing.draw('main', source.id, request).then(
      (layers) => {
        if (!layers || latest.current.sound !== source.id) return;
        // After an undo the right sheet can be up already. Then a stray one must not replace it.
        const wanted = latest.current.key;
        setDrawn((shown) =>
          shown?.key === wanted && key !== wanted ? shown : { key, layout, layers },
        );
      },
      () => setFailure(key),
    );
  }, [drawing, source, key]);

  const current = Boolean(layout && drawn && drawn.key === key);
  // Marks only fit the layout they were drawn for.
  const fitting = current ? layout : drawn?.layout;
  const sheet = useMemo(
    () => (fitting && drawn ? { ...fitting, layers: drawn.layers } : null),
    [fitting, drawn],
  );
  return { sheet, current, failed: key !== null && failure === key };
}
