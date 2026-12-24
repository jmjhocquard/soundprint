import { type CSSProperties, useDeferredValue, useMemo, useRef, useState } from 'react';
import { download } from '../export/download.ts';
import { type PngSize, pixelSize, toPng } from '../export/png.ts';
import { toSvg } from '../export/svg.ts';
import { compose } from '../poster/compose.ts';
import { LAYOUTS, type PosterSettings } from '../poster/options.ts';
import type { Typesetter } from '../poster/typesetter.ts';
import { Controls } from './Controls.tsx';
import { exportFileName, titleFromFile } from './messages.ts';
import { PosterSvg } from './PosterSvg.tsx';
import { SourcePanel } from './SourcePanel.tsx';
import { DEMO_TITLE, type Source, useImport } from './session.ts';
import { useFileDrop } from './useFileDrop.ts';

const OPENING_SETTINGS: PosterSettings = {
  title: DEMO_TITLE,
  layout: 'line',
  palette: 'acid',
  shape: 'portrait',
  detail: 2,
};
const OPENING_PNG_SIZE: PngSize = 3000;

interface Notice {
  text: string;
  failed: boolean;
}

export function Studio({ demo, type }: { demo: Source; type: Typesetter }) {
  const [source, setSource] = useState(demo);
  const [settings, setSettings] = useState(OPENING_SETTINGS);
  const [pngSize, setPngSize] = useState<PngSize>(OPENING_PNG_SIZE);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [exporting, setExporting] = useState(false);
  /** The title this app filled in. Once the person edits it, new files leave it alone. */
  const suggestedTitle = useRef(DEMO_TITLE);

  const show = (next: Source, title: string) => {
    const previous = suggestedTitle.current;
    suggestedTitle.current = title;
    setSource(next);
    setNotice(null);
    setSettings((current) => (current.title === previous ? { ...current, title } : current));
  };

  const { activity, start, cancel, dismiss } = useImport((next) =>
    show(next, titleFromFile(next.name)),
  );
  const change = (patch: Partial<PosterSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
    setNotice(null);
    dismiss();
  };
  const open = (file: File) => {
    setNotice(null);
    void start(file);
  };
  const dragging = useFileDrop(open);

  const reset = () => {
    cancel();
    suggestedTitle.current = DEMO_TITLE;
    setSource(demo);
    setSettings(OPENING_SETTINGS);
    setPngSize(OPENING_PNG_SIZE);
    setNotice({ text: 'Everything is back to the demo.', failed: false });
  };

  const poster = useMemo(
    () => compose(source.analysis, source.name, settings, type),
    [source, settings, type],
  );
  const { title, palette } = useDeferredValue(settings);
  const thumbnails = useMemo(
    () =>
      LAYOUTS.map(({ id, name }) => ({
        id,
        name,
        poster: compose(
          source.analysis,
          source.name,
          { title, palette, layout: id, shape: 'portrait', detail: 0 },
          type,
        ),
      })),
    [source, title, palette, type],
  );
  const usesSystemFont = poster.nodes.some(
    (node) => node.kind === 'text' && node.face === 'display',
  );

  const exportSvg = () => {
    const name = exportFileName(settings.title, settings.layout, 'svg');
    download(new Blob([toSvg(poster)], { type: 'image/svg+xml' }), name);
    setNotice({ text: `Exported ${name}`, failed: false });
  };

  const exportPng = async () => {
    if (exporting) return;
    const name = exportFileName(settings.title, settings.layout, 'png');
    const { width, height } = pixelSize(poster, pngSize);
    setExporting(true);
    try {
      download(await toPng(poster, pngSize), name);
      setNotice({
        text: `Exported ${name}, ${width}\u00a0×\u00a0${height}\u00a0px`,
        failed: false,
      });
    } catch {
      setNotice({ text: "The PNG didn't export. Try a smaller size, or SVG.", failed: true });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="studio">
      <header className="masthead">
        <h1 className="wordmark">Soundprint</h1>
        <div className="masthead-actions">
          <a className="text-button" href="https://github.com/jmjhocquard/soundprint">
            GitHub
          </a>
          <button type="button" className="text-button" onClick={reset}>
            Reset
          </button>
        </div>
      </header>

      <main
        className="wall"
        data-dragging={dragging || undefined}
        style={{ '--ratio': poster.width / poster.height } as CSSProperties}
      >
        <div className="sheet">
          <PosterSvg poster={poster} />
        </div>
        {dragging && <p className="drop-hint">Drop to make a poster</p>}
      </main>

      <section className="rail" aria-label="Poster settings">
        <SourcePanel
          source={source}
          activity={activity}
          onFile={open}
          onCancel={cancel}
          onDemo={() => {
            cancel();
            show(demo, DEMO_TITLE);
          }}
        />
        <Controls
          settings={settings}
          thumbnails={thumbnails}
          pngSize={pngSize}
          usesSystemFont={usesSystemFont}
          onChange={change}
          onPngSize={(size) => {
            setPngSize(size);
            setNotice(null);
          }}
        />
      </section>

      <footer className="export">
        <button
          type="button"
          className="button primary"
          onClick={exportPng}
          aria-disabled={exporting}
        >
          Export PNG
        </button>
        <button type="button" className="button" onClick={exportSvg}>
          Export SVG
        </button>
        <p className="notice" role="status" data-failed={notice?.failed || undefined}>
          {notice?.text}
        </p>
      </footer>
    </div>
  );
}
