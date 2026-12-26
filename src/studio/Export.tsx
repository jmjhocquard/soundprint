import { Popover } from '@base-ui/react/popover';
import { ExportIcon } from '@phosphor-icons/react/dist/csr/Export';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { inUnit } from '../doc/formats.ts';
import type { View } from '../editor/editor.ts';
import { canPack } from '../output/photo.ts';
import { pngSize } from '../output/png.ts';
import { Button, Choice, Choices, Fader, onSinglePress, TextField, Toggle } from './controls.tsx';
import { sizeOf } from './Documents.tsx';
import { download } from './download.ts';
import {
  aboutFile,
  contentsOf,
  type ExportChoice,
  FIRST_CHOICE,
  fileStem,
  longestOf,
  OWN_SIZE,
  PURPOSES,
  serves,
} from './exporting.ts';
import { Num, Pick } from './fields.tsx';
import {
  exportFailure,
  FILE_KINDS,
  type FileKind,
  isPixels,
  pngChoices,
  stemOf,
  toFile,
} from './files.ts';
import { NotReadyError, type Session } from './session.ts';
import { Unprinted } from './Unprinted.tsx';
import { useOffSheet } from './useBeside.ts';

interface ExportProps {
  session: Session;
  view: View;
  open: boolean;
  onOpen(open: boolean): void;
  /** Pixels of height that it has while it is open. */
  onTall(pixels: number): void;
  /** How it ended, when that can no longer be read here because the panel was closed. */
  onEnd(text: string, failed: boolean): void;
  /** Goes on to films. */
  onFilm(): void;
}

type Said = { tone: 'busy' | 'done' | 'failed'; text: string };

export function Export({ session, view, open, onOpen, onTall, onEnd, onFilm }: ExportProps) {
  const place = useOffSheet(8);
  const panel = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      const observer = new ResizeObserver(() => onTall(element.offsetHeight));
      observer.observe(element);
      return () => {
        observer.disconnect();
        onTall(0);
      };
    },
    [onTall],
  );
  const { doc, shown } = view;
  const { page } = doc;
  const { scene } = shown;
  const [choice, setChoice] = useState<ExportChoice>(FIRST_CHOICE);
  const [aim, setAim] = useState<string | null>(null);
  /** A name of one's own lasts until the sheet is called something else. */
  const [named, setNamed] = useState({ stem: '', text: '' });
  const [webp, setWebp] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const seen = useRef(open);
  useEffect(() => {
    seen.current = open;
  }, [open]);
  const end = (tone: 'done' | 'failed', text: string) => {
    setSaid({ tone, text });
    if (!seen.current) onEnd(text, tone === 'failed');
  };
  useEffect(() => {
    void canPack('webp').then(setWebp);
  }, []);

  const change = (part: Partial<ExportChoice>) => {
    setChoice((now) => ({ ...now, ...part }));
    if (said?.tone !== 'busy') setSaid(null);
  };
  const busy = said?.tone === 'busy';
  const { kind, size } = choice;
  const { name: type, ending, use } = FILE_KINDS[kind];
  const pixels = isPixels(kind);
  const purpose =
    PURPOSES.find((one) => one.id === aim && serves(choice, one)) ??
    PURPOSES.find((one) => serves(choice, one));

  const bleed = choice.bleed && page.bleed > 0;
  const sizes = pngChoices(scene, page.unit, bleed);
  const longest = longestOf(choice, sizes);
  const { width, height, scale } = pngSize(scene, { longest, bleed });
  const own = typeof size === 'object';
  const around = bleed ? page.bleed * 2 : 0;
  const side = (length: number) => inUnit(length + around, page.unit);
  const measures = `${side(page.width)} × ${side(page.height)} ${page.unit}`;
  const dpi = Math.round(scale * 25.4);
  const facts = pixels
    ? `${width} × ${height} px${page.unit === 'px' ? '' : `, ${measures} at ${dpi} dpi`}`
    : measures;

  const stem = stemOf(doc);
  const text = named.stem === stem ? named.text : '';
  const fileName = `${fileStem(text) || stem}.${ending}`;
  // Only looked for while it can be read.
  const about = useMemo(
    () => (open ? aboutFile(kind, contentsOf(scene, session.pictures.get), page.unit) : ''),
    [open, kind, scene, session, page.unit],
  );

  const setLongest = (value: number) =>
    change({ size: { longest: longestOf({ size: { longest: value } }, sizes) } });

  const save = async () => {
    if (running.current) return;
    const work = new AbortController();
    running.current = work;
    const { signal } = work;
    setSaid({ tone: 'busy', text: 'Waiting for fonts and artwork' });
    try {
      const { doc, shown } = await session.complete(signal);
      setSaid({ tone: 'busy', text: `Making ${fileName}` });
      // Lets the message paint before a large drawing begins.
      await new Promise((resolve) => setTimeout(resolve, 30));
      let tenths = 0;
      const file = await toFile(
        shown.scene,
        doc.page.unit,
        {
          ...choice,
          longest: longestOf(choice, pngChoices(shown.scene, doc.page.unit, bleed)),
          ...{ bleed, marks: choice.marks && page.bleed > 0 },
        },
        session.pictures.get,
        {
          signal,
          onStep: (share) => {
            // Reading out every step would help nobody.
            if (Math.floor(share * 10) <= tenths) return;
            tenths = Math.floor(share * 10);
            // A browser can pack a large picture for half a minute, and says nothing of it.
            const text =
              tenths < 10 ? `Making ${fileName}, ${tenths * 10}%` : `Packing ${fileName}…`;
            setSaid({ tone: 'busy', text });
          },
        },
      );
      signal.throwIfAborted();
      download(file, fileName);
      end('done', `Saved ${fileName}, ${sizeOf(file.size)}.`);
    } catch (error) {
      if (signal.aborted) end('done', 'Stopped. Nothing was saved.');
      else end('failed', error instanceof NotReadyError ? error.message : exportFailure(error));
    } finally {
      running.current = null;
    }
  };

  const kinds = (Object.keys(FILE_KINDS) as FileKind[]).filter((id) => id !== 'webp' || webp);
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next && !busy) setSaid(null);
        onOpen(next);
      }}
    >
      <Popover.Trigger className="button button-solid">
        <ExportIcon size={18} />
        <span>Export</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="popup-positioner" {...place}>
          <Popover.Popup ref={panel} className="popup export">
            <Popover.Title className="popup-title">Export</Popover.Title>
            <Choices className="export-choices" disabled={busy}>
              <Pick<string>
                label="Made for"
                value={purpose?.id ?? null}
                other="My own settings"
                groups={[{ options: PURPOSES }]}
                onChange={(id) => {
                  setAim(id);
                  change(PURPOSES.find((one) => one.id === id)?.choice ?? {});
                }}
              />
              <Choice<FileKind>
                label="File"
                value={kind}
                options={kinds.map((id) => ({ id, name: FILE_KINDS[id].name }))}
                onChange={(id) => change({ kind: id })}
              />
              <p className="quiet">{purpose?.hint ?? use}</p>
              {pixels && (
                <Pick<string>
                  label="Size"
                  value={own ? 'own' : String(Math.min(sizes.length - 1, size))}
                  groups={[
                    {
                      options: [
                        ...sizes.map((one, i) => ({
                          id: String(i),
                          name: `${one.width} × ${one.height}`,
                          note: one.use,
                        })),
                        { id: 'own', name: 'A size of my own' },
                      ],
                    },
                  ]}
                  onChange={(id) => change({ size: id === 'own' ? { longest } : Number(id) })}
                />
              )}
              {pixels && own && (
                <div className="export-own">
                  {(
                    [
                      ['Width', width],
                      ['Height', height],
                    ] as const
                  ).map(([label, value]) => (
                    <Num
                      key={label}
                      label={label}
                      hint="The other side follows, so the sheet keeps its shape."
                      value={value}
                      unit="px"
                      digits={0}
                      min={1}
                      max={OWN_SIZE.most}
                      onCommit={(next) => setLongest((next * longest) / value)}
                    />
                  ))}
                  {page.unit !== 'px' && (
                    <Num
                      label="To the inch"
                      hint="Pixels to the inch when the sheet is printed at its own size."
                      value={dpi}
                      unit="dpi"
                      digits={0}
                      min={1}
                      onCommit={(next) => setLongest((next * longest) / (scale * 25.4))}
                    />
                  )}
                </div>
              )}
              {(kind === 'jpeg' || kind === 'webp') && (
                <Fader
                  label="Quality"
                  hint="Lower makes a smaller file. The edges of strong colours suffer first."
                  value={choice.quality}
                  {...{ rest: FIRST_CHOICE.quality, min: 40, max: 100, step: 1, unit: '%' }}
                  onChange={(quality) => change({ quality })}
                />
              )}
              {kind !== 'jpeg' && (
                <Toggle
                  label="Leave out the paper"
                  hint="The sheet colour is left transparent."
                  checked={choice.bare}
                  onChange={(bare) => change({ bare })}
                />
              )}
              {page.bleed > 0 && (
                <Toggle
                  label="With bleed"
                  hint="Keeps the picture outside the trimmed edge."
                  checked={choice.bleed}
                  onChange={(bleed) => change({ bleed })}
                />
              )}
              {page.bleed > 0 && kind === 'pdf' && (
                <Toggle
                  label="Crop marks"
                  hint="Lines that show the printer where to cut."
                  checked={choice.marks}
                  onChange={(marks) => change({ marks })}
                />
              )}
              {page.bleed === 0 && purpose?.id === 'shop' && (
                <p className="quiet">
                  This sheet has no bleed. Most printers ask for 3 mm. Set it with the size of the
                  sheet.
                </p>
              )}
              <TextField
                label="Name"
                hint="Of the file. The ending is added."
                value={text}
                maxLength={120}
                placeholder={stem}
                onChange={(next) => {
                  setNamed({ stem, text: next });
                  if (!busy) setSaid(null);
                }}
              />
              <p className="export-facts">
                {facts}
                {about && <span>{about}</span>}
              </p>
              <Unprinted view={view} />
            </Choices>
            <div className="export-foot">
              {busy ? (
                <Button
                  className="export-save"
                  label="Stop"
                  onClick={onSinglePress(() => running.current?.abort())}
                />
              ) : (
                <Button
                  solid
                  className="export-save"
                  label={`Save ${type}`}
                  onClick={onSinglePress(save)}
                />
              )}
              <p className="export-status" role="status" data-tone={said?.tone}>
                {said?.text}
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
