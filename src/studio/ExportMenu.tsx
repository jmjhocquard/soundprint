import { Popover } from '@base-ui/react/popover';
import { ExportIcon } from '@phosphor-icons/react/dist/csr/Export';
import { useRef, useState } from 'react';
import { download } from '../render/download.ts';
import { toPdf } from '../render/pdf.ts';
import { CanvasLimitError, PNG_SIZES, type PngSize, pixelSize, toPng } from '../render/png.ts';
import { toSvg } from '../render/svg.ts';
import type { Sheet } from '../sheet/model.ts';
import { FORMATS, one, type Settings } from '../sheet/options.ts';
import { Button, Choice, Toggle } from './controls.tsx';
import { exportFileName } from './messages.ts';

type Kind = 'pdf' | 'svg' | `png-${PngSize}`;

interface ExportMenuProps {
  sheet: Sheet | null;
  settings: Settings;
  /** False while newer marks are still being drawn. */
  current: boolean;
}

export function ExportMenu({ sheet, settings, current }: ExportMenuProps) {
  const [kind, setKind] = useState<Kind>('png-4000');
  const [bare, setBare] = useState(false);
  const [state, setState] = useState<{ tone: 'busy' | 'done' | 'failed'; text: string } | null>(
    null,
  );
  /** One file at a time, whatever happens to the message meanwhile. */
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const liveText = sheet?.nodes.some((node) => node.kind === 'text') ?? false;
  const { millimetres } = one(FORMATS, settings.format);
  const [short, long] = millimetres;
  const page: readonly [number, number] = settings.landscape ? [long, short] : [short, long];
  const print = page.map((side) => Math.round(side)).join(' × ');
  const extension = kind === 'pdf' ? 'pdf' : kind === 'svg' ? 'svg' : 'png';

  const options: { id: Kind; name: string; use: string; size: string }[] = [
    { id: 'pdf', name: 'PDF', use: 'For the printer. Vector.', size: `${print} mm` },
    { id: 'svg', name: 'SVG', use: 'For editing. One group per ink.', size: `${print} mm` },
    ...PNG_SIZES.map((longest, i) => {
      const { width, height } = sheet ? pixelSize(sheet, longest) : { width: 0, height: 0 };
      return {
        id: `png-${longest}` as Kind,
        name: 'PNG',
        use: ['For a screen.', 'For most uses.', 'For a large print.'][i] as string,
        size: `${width} × ${height} px`,
      };
    }),
  ];

  const save = async () => {
    if (!sheet || running.current) return;
    running.current = true;
    setBusy(true);
    const name = exportFileName(settings.title, settings.preset, extension);
    setState({ tone: 'busy', text: `Making ${name}` });
    // Lets the message paint before a large drawing blocks the page.
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      let blob: Blob;
      if (kind === 'svg') {
        const text = toSvg(sheet, { paper: !bare, millimetres: page });
        blob = new Blob([text], { type: 'image/svg+xml' });
      } else if (kind === 'pdf') blob = await toPdf(sheet, { paper: !bare, millimetres: page });
      else blob = await toPng(sheet, Number(kind.slice(4)) as PngSize, { paper: !bare });
      download(blob, name);
      setState({ tone: 'done', text: `Saved ${name}, ${formatBytes(blob.size)}.` });
    } catch (error) {
      setState({ tone: 'failed', text: failure(error) });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <Popover.Root onOpenChange={(open) => open && !busy && setState(null)}>
      <Popover.Trigger className="button button-solid" disabled={!sheet}>
        <ExportIcon size={18} />
        <span>Export</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="popup-positioner" sideOffset={8} align="end">
          <Popover.Popup className="popup export">
            <Popover.Title className="popup-title">Export</Popover.Title>
            <Choice<Kind>
              label="File"
              className="files"
              value={kind}
              options={options.map(({ id, name, use, size }) => ({
                id,
                name: `${name}, ${size}. ${use}`,
                face: (
                  <>
                    <strong>{name}</strong>
                    <span>{use}</span>
                    <span className="files-size">{size}</span>
                  </>
                ),
              }))}
              onChange={(next) => {
                setKind(next);
                if (!busy) setState(null);
              }}
            />
            <Toggle
              label="Leave out the paper"
              hint="The sheet colour is left transparent."
              checked={bare}
              onChange={setBare}
            />
            {liveText && kind !== 'pdf' && (
              <p className="caution">
                {kind === 'svg'
                  ? 'Some characters are not in the fonts here, so the SVG holds them as live text in a system font. They can look different on another computer.'
                  : 'Some characters are not in the fonts here, so they print in a system font.'}
              </p>
            )}
            {liveText && kind === 'pdf' && (
              <p className="caution">
                Some characters are not in the fonts here, so they cannot go in a PDF as outlines.
                Choose PNG or SVG, or change the words.
              </p>
            )}
            <div className="export-foot">
              <Button
                solid
                className="export-save"
                label={`Save ${extension.toUpperCase()}`}
                disabled={!current || busy || (liveText && kind === 'pdf')}
                onClick={save}
              />
              <p className="export-status" role="status" data-tone={state?.tone}>
                {state?.text}
              </p>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function failure(error: unknown): string {
  if (error instanceof CanvasLimitError) {
    return 'This browser cannot make a PNG that large. Choose a smaller size, or save an SVG or PDF.';
  }
  return 'The file could not be made. Try another format.';
}

function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
