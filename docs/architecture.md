# How Soundprint is built

React, Vite and strict TypeScript, with hand-written CSS on top of [Base UI](https://base-ui.com). There is no server. The build is a folder of static files.

```
src/audio     decoding, limits, measuring, the built-in pieces
src/art       24 families of drawing: measurements in, flat layers of marks out
src/doc       the document: its types, pages, layouts, palettes, and the one way in from outside
src/text      setting type with HarfBuzz: shaping, line breaks, lines that bend
src/fonts     the catalogue of fonts, loading them, fonts from a person's own files
src/scene     a document and what it needs become a scene: outlines, inks and pictures in place
src/output    one scene to canvas, PNG, JPEG, WebP, SVG, PDF, film and ZIP
src/editor    every change to a document as a plain function, history, selection, snapping
src/presets   the preset collections, and finding things in them
src/storage   documents, pictures, sounds and fonts in the browser's database
src/studio    the React interface
src/v1        settings and presets of version 1, so that old links still open
```

Everything above `src/studio` works without a page, apart from loading files, and is tested in Node.

## From sound to sheet

1. **Import** (`audio/import.ts`) checks size, length and channels before it decodes. Decodes run one at a time, because browsers cannot stop one.
2. **Measure** (`audio/extract.ts`, `audio/structure.ts`) runs in a worker made for that file. Cancelling ends the worker. What comes out is a `SoundMap`: about 2 MB, whatever the length of the file. The decoded audio is let go. [What is measured](analysis.md) has the numbers.
3. **Evaluate** (`scene/evaluate.ts`) lays out the document, sets its words and gives a scene, at once and on the main thread. What is not there yet (a font, a sound, a drawing) is listed, and something stands in for it.
4. **Generate** (`art/generate.ts`) draws the artwork that was missing in a second worker, which stays alive. Each object has a lane, and a newer job replaces the one waiting in its lane, so dragging a slider never builds a queue. Then the document is evaluated again.
5. **Draw** (`output/`) walks the scene. The screen and every file go through the same steps.

`studio/session.ts` holds the open document together with its fonts, sounds, drawings and pictures, and knows what is still on its way and what will never come.

## Rules that hold everywhere

- **A document is plain JSON.** Undo, saving, links, copying and export use that one value. Everything from outside goes through `readDoc`, which never throws and replaces what it cannot use.
- **One unit.** Lengths are millimetres, whatever unit a person sees.
- **No chance and no clock in a drawing.** Random choices come from a generator seeded by the sound and a number that is part of the document. The same document gives the same sheet.
- **Every mark knows its time.** That is what lets a drawing move with the sound, and why no form has a separate animation.
- **Nothing leaves the computer.** The built page carries a content policy that forbids any other address.

## Decisions

Each of these pages says what was chosen, what it was measured against and what was left out.

1. [One document, one scene](decisions/0001-document-and-scene.md)
2. [Engines and libraries](decisions/0002-engines-and-libraries.md)
3. [Settings that follow the sound](decisions/0003-sound-mappings.md)
4. [Print effects](decisions/0004-print-effects.md)
5. [Where documents are kept](decisions/0005-storage.md)
6. [A series is one document](decisions/0006-series.md)
7. [Motion is worked out, never recorded](decisions/0007-motion.md)
8. [One scene, five kinds of file](decisions/0008-exports.md)

[Development](development.md) says how to run, test and extend it.
