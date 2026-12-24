# How Soundprint is built

React, Vite and strict TypeScript, with hand-written CSS. There is no server. The build is a folder of static files.

```
src/audio     decoding, limits, measuring, the built-in pieces
src/art       the six families: measurements in, flat layers of marks out
src/sheet     formats, layouts, type, presets: marks plus words make a sheet
src/render    one sheet to canvas, PNG, SVG or PDF, and the print that follows playback
src/studio    the React interface
```

`audio`, `art` and `sheet` do not touch the page, apart from loading files and fonts, so they are tested in Node.

## From file to sheet

1. **Import** (`audio/import.ts`) checks size, length and channels before it decodes. Decodes run one at a time, because browsers cannot stop one.
2. **Measure** (`audio/extract.ts`, `audio/structure.ts`) runs in a worker made for that file. Cancelling ends the worker. Samples arrive in chunks, and the result does not depend on the chunk size. What comes out is a `SoundMap`: a few megabytes, whatever the length of the file. The decoded audio is let go.
3. **Generate** (`art/generate.ts`) turns a `SoundMap` and settings into layers. It runs in a second worker, which stays alive. Each kind of job has a lane, and a newer job replaces the one waiting in its lane, so dragging a slider never builds a queue. The main sheet goes before the preset pictures.
4. **Compose** (`sheet/compose.ts`) sets the words on the main thread, which makes typing and colours immediate, and adds the layers.
5. **Render** (`render/`) walks the finished sheet.

## Layers

A layer is packed typed arrays of lines, shapes or dots in one flat ink. Every mark carries the time it belongs to, from 0 to 1. That is what lets the sheet print along with the sound, and it is why there is no separate animation version of any artwork.

Canvas, PNG, SVG and PDF all draw through the same `Pen` calls (`render/pen.ts`). Browser tests save files from every family and compare them with the stage.

Each ink is one printing plate. Where lines of one ink cross, they do not get darker. Where two inks cross with overprint on, they mix. Canvas draws such a plate on its own surface, in bands so that a 6000 px sheet needs no second full-size bitmap. SVG blends one group per ink as a whole, and PDF one transparency group per ink. An ink that would disappear against the paper when mixed (`overprint()` in `sheet/compose.ts`) prints solid.

## Determinism

There is no `Math.random` or clock in the artwork. Random choices come from a generator seeded by the sound and the variation number.

## Settings

All settings are one plain object (`studio/settings.ts`). Undo keeps earlier objects, and a drag counts as one step. A link holds the same object after the `#`. Links are untrusted input: every field is checked, numbers are brought back into range, and a link that does not parse is refused.

## Tests

- **Unit** (`tests/`): the analysis against known signals (sines, silence, impulses, clicks, noise, opposite phases), every preset against every built-in piece, every parameter at both ends, every layout in every format, and the bytes of PDF and SVG files.
- **Browser** (`e2e/`): the production build under its real path, in Chromium, Firefox and WebKit, and on an emulated phone. Any unexpected console message fails a test.
