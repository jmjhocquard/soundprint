import { Popover } from '@base-ui/react/popover';
import { ExportIcon } from '@phosphor-icons/react/dist/csr/Export';
import { useRef, useState } from 'react';
import { inUnit } from '../doc/formats.ts';
import type { View } from '../editor/editor.ts';
import { download } from '../render/download.ts';
import { Button, Choice, Toggle } from '../studio/controls.tsx';
import { exportFailure, type FileKind, pngChoices, stemOf, toFile } from './files.ts';
import { NotReadyError, type Session } from './session.ts';

type Kind = 'pdf' | 'svg' | `png-${number}`;

interface ExportProps {
  session: Session;
  view: View;
  open: boolean;
  onOpen(open: boolean): void;
  /** Goes on to films. */
  onFilm(): void;
}

export function Export({ session, view, open, onOpen, onFilm }: ExportProps) {
  const { page } = view.doc;
  const { scene } = view.shown;
  // By its place in the list, so that it still means the same on another page size.
  const [kind, setKind] = useState<Kind>('png-1');
  const [bare, setBare] = useState(false);
  const [bleed, setBleed] = useState(true);
  const [marks, setMarks] = useState(true);
  const [state, setState] = useState<{ tone: 'busy' | 'done' | 'failed'; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const withBleed = bleed && page.bleed > 0;
  const sizes = pngChoices(scene, page.unit, withBleed);
  const type = kind.slice(0, 3) as FileKind;
  const png = Math.min(sizes.length - 1, Number(kind.slice(4)));
  const around = withBleed ? page.bleed * 2 : 0;
  const side = (length: number) => inUnit(length + around, page.unit);
  const size = `${side(page.width)} × ${side(page.height)} ${page.unit}`;
  const options: { id: Kind; name: string; use: string; size: string }[] = [
    { id: 'pdf', name: 'PDF', use: 'For the printer. Vector.', size },
    { id: 'svg', name: 'SVG', use: 'For editing. One group per ink.', size },
    ...sizes.map(({ width, height, use }, i) => ({
      ...{ id: `png-${i}` as Kind, name: 'PNG', use },
      size: `${width} × ${height} px`,
    })),
  ];

  const save = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setState({ tone: 'busy', text: 'Waiting for fonts and artwork' });
    try {
      const { doc, shown } = await session.complete();
      const name = `${stemOf(doc)}.${type}`;
      setState({ tone: 'busy', text: `Making ${name}` });
      // Lets the message paint before a large drawing blocks the page.
      await new Promise((resolve) => setTimeout(resolve, 30));
      const chosen = pngChoices(shown.scene, doc.page.unit, withBleed);
      const longest = chosen[Math.min(chosen.length - 1, png)]?.longest ?? 2000;
      const blob = await toFile(
        shown.scene,
        doc.page.unit,
        { kind: type, longest, bare, bleed: withBleed, marks: marks && page.bleed > 0 },
        session.pictures.get,
      );
      download(blob, name);
      setState({ tone: 'done', text: `Saved ${name}, ${formatBytes(blob.size)}.` });
    } catch (error) {
      const text = error instanceof NotReadyError ? error.message : exportFailure(error);
      setState({ tone: 'failed', text });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next && !busy) setState(null);
        onOpen(next);
      }}
    >
      <Popover.Trigger className="button button-solid">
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
              value={type === 'png' ? `png-${png}` : kind}
              options={options.map(({ id, name, use, size: measures }) => ({
                id,
                name: `${name}, ${measures}. ${use}`,
                face: (
                  <>
                    <strong>{name}</strong>
                    <span>{use}</span>
                    <span className="files-size">{measures}</span>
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
            {page.bleed > 0 && (
              <Toggle
                label="With bleed"
                hint="Keeps the picture outside the trimmed edge."
                checked={bleed}
                onChange={setBleed}
              />
            )}
            {page.bleed > 0 && type === 'pdf' && (
              <Toggle
                label="Crop marks"
                hint="Lines that show the printer where to cut."
                checked={marks}
                onChange={setMarks}
              />
            )}
            <div className="export-foot">
              <Button
                solid
                className="export-save"
                label={`Save ${type.toUpperCase()}`}
                disabled={busy}
                onClick={save}
              />
              <p className="export-status" role="status" data-tone={state?.tone}>
                {state?.text}
              </p>
              <Button
                label="Save in motion"
                hint="A film with its sound, or numbered pictures."
                disabled={busy}
                onClick={onFilm}
              />
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
