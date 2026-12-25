# 6. A series is one document

Several sheets that belong together, such as the tracks of an album or several readings of one track, are kept as **one document and a list**. The document is the pattern. The list says what each sheet has of its own: its sound, its words, and a number called its turn.

```
series: { vary: ['palette', 'params'], sheets: [{ id, sound, details, turn }] }
```

`sheetOf(pattern, sheet)` in `src/editor/series.ts` works a sheet out whenever it is needed. Nothing about a sheet is stored twice, so a change to the pattern reaches all of them, and undo, automatic saving and saved files cover a series without code of their own.

## What sheets share

Everything, until a person lets something differ. `vary` can hold colours, layout, typefaces, family, form, settings and chance.

- What differs follows from the **turn**, never from the place in the list. Putting sheets in another order, or taking one out, changes none of the others. Each turn is given once. Turn 0 is the pattern itself.
- Colours, layouts and typefaces go round within the group that the pattern's own belongs to, so a quiet pattern gets quiet sheets.
- Settings move a little, by the rule that variations have had since 1.0. Those listed as `held` on an artwork stay.
- Locked objects are the same on every sheet.
- The title is the sheet's own, or the pattern's for the same sound, or comes from the name of the file without the number of its track. The artist of a built-in piece never lands on somebody else's track.

## How the brief's points are served

| Asked for                                                       | Served by                                                                             |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Several tracks of one album, record collections                 | "Add tracks" takes many files and measures them one after another                     |
| A consistent series, one visual identity                        | Nothing differs unless it is allowed to                                               |
| Comparing pieces with the same drawing                          | The same pattern for all, side by side in the dialog and on the contact sheet         |
| Several readings of one track                                   | "Another version", with whatever may differ                                           |
| Locking type, palette, layout, margins, words, family, settings | All shared by default. "Settings that stay" holds single ones                         |
| Batch generation, names, order                                  | One ZIP with `01-title.pdf`, `02-title.pdf`, in the order of the series               |
| Contact sheets and previews                                     | An A3 sheet as PDF (vectors) or PNG, with number, title and artist                    |
| No needless memory                                              | Only what was measured stays. The audio of a track is dropped, so it cannot be played |

## Files

- A sheet with a missing font, sound, picture or artwork stops the whole export, and the message names the sheet. A series that lacks one sheet without saying so would be worse than none.
- `src/output/zip.ts` writes archives that only store, because PDF and PNG are packed already. No library is needed for that. It refuses what the format cannot hold without its extension for large files (4 GB, 65,534 files). The tests read the archives with Python.
- The contact sheet is a scene like any other (`src/output/contact.ts`), so every writer can draw it.

## Limits

200 sheets. About 2 MB stay in memory and in the browser's storage for each track. A sheet cannot be moved about by itself: "Open as its own document" makes a copy that no longer follows the series.
