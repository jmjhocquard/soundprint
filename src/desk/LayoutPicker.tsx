import { Popover } from '@base-ui/react/popover';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { useId, useMemo, useState } from 'react';
import { LAYOUT_GROUPS, LAYOUTS, layoutOf } from '../doc/layouts.ts';
import type { Doc } from '../doc/types.ts';
import type { Editor } from '../editor/editor.ts';
import { layAll, setLayout, withParts } from '../editor/page.ts';
import { Button, Choice, useHint } from '../studio/controls.tsx';
import { SheetSample } from './SheetSample.tsx';
import type { Session } from './session.ts';
import { useBeside } from './useBeside.ts';

interface LayoutPickerProps {
  session: Session;
  editor: Editor;
  doc: Doc;
}

const HINT = `${LAYOUTS.length} layouts, each shown with this sheet. What you placed by hand stays where it is.`;

/** The way the sheet is arranged, chosen from pictures of the sheet itself. */
export function LayoutPicker({ session, editor, doc }: LayoutPickerProps) {
  const id = useId();
  const about = useHint(HINT);
  const beside = useBeside(94);
  // The pictures stay as they were when the list was opened, or each choice would draw all again.
  const [seen, setSeen] = useState<Doc | null>(null);
  const now = doc.layout?.id ?? null;
  const choose = (next: string | null) =>
    editor.edit(
      'Change layout',
      (from, shown) => setLayout(from, shown, next),
      next === null ? undefined : 'layout',
    );
  return (
    <div className="pick" data-hint={HINT}>
      <span id={id} className="pick-label">
        Arrange
      </span>
      {about.note}
      <Popover.Root onOpenChange={(open) => open && setSeen(doc)}>
        <Popover.Trigger
          className="pick-field"
          aria-labelledby={`${id} ${id}-now`}
          aria-describedby={about.id}
        >
          <span id={`${id}-now`}>{layoutOf(now ?? '')?.name ?? 'By hand'}</span>
          <span className="pick-icon">
            <CaretDownIcon size={12} />
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="popup-positioner" {...beside}>
            <Popover.Popup className="popup layouts">
              <Popover.Title className="unseen">Layouts</Popover.Title>
              <div className="layouts-top">
                <Button
                  label="By hand"
                  hint="Takes everything out of the layout, exactly where it is now."
                  pressed={now === null}
                  onClick={() => now !== null && choose(null)}
                />
              </div>
              <div className="palette-groups">
                {LAYOUT_GROUPS.map(({ name, says, layouts }) => (
                  <section key={name} className="palette-group">
                    <h3>{name}</h3>
                    <p className="quiet">{says}</p>
                    <Choice<string>
                      label={name}
                      className="layouts-list"
                      value={layouts.includes(now ?? '') ? (now as string) : ''}
                      options={layouts.map((one) => {
                        const { name: called, hint } = layoutOf(one) as {
                          name: string;
                          hint: string;
                        };
                        return {
                          ...{ id: one, name: called, hint },
                          face: (
                            <>
                              {seen && <Sample {...{ session, layout: one }} doc={seen} />}
                              <span className="palette-name">{called}</span>
                            </>
                          ),
                        };
                      })}
                      onChange={choose}
                    />
                  </section>
                ))}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

function Sample({ session, doc, layout }: { session: Session; doc: Doc; layout: string }) {
  const sample = useMemo(() => {
    // Shown with everything in it, which is what the layout looks like by itself.
    const choice = { title: 1, caption: 0.0165, ...doc.layout, id: layout };
    return layAll({ ...withParts(doc, layout), layout: choice });
  }, [doc, layout]);
  return (
    <span className="layouts-frame">
      <SheetSample {...{ session }} doc={sample} className="layouts-sample" />
    </span>
  );
}
