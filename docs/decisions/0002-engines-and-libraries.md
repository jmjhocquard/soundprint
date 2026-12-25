# 2. Engines and libraries

Status: accepted for 2.0.

Measured on 2026-12-24 with small prototypes. Sizes are minified and gzipped, in units of 1024 bytes.

## Editor and renderers: our own

Fabric.js, Konva and Paper.js were run with two multiply inks of 10,000 lines each. SVG.js and PixiJS were judged from their documentation.

|                         | Vector export                   | Overprint of whole inks         | Draw 20,000 lines, first / again | Size |
| ----------------------- | ------------------------------- | ------------------------------- | -------------------------------- | ---- |
| Fabric 7.4.0            | SVG without blend modes, no PDF | right on canvas                 | 544 / 134 ms                     | 84K  |
| Konva 10.14.0           | none                            | wrong unless cached as a bitmap | 336 / 196 ms                     | 46K  |
| Paper.js 0.17.0         | SVG with blends, no PDF         | right                           | 317 / 155 ms                     | 105K |
| Own canvas, SVG and PDF | both, exact                     | right                           | 141 / 137 ms                     | 0    |

Speed does not decide it. Each library brings a second scene model that would have to be kept equal to our exports. The editor is therefore a canvas for the picture with real DOM and SVG elements over it for selection, handles and text entry.

## Text: HarfBuzz

harfbuzzjs 1.6.4 (MIT) replaces opentype.js 2.0.2.

|                                                            | HarfBuzz                  | opentype.js              |
| ---------------------------------------------------------- | ------------------------- | ------------------------ |
| Small capitals, swashes, stylistic sets, old-style figures | yes                       | ignored without an error |
| Arabic and Devanagari                                      | right                     | wrong glyphs and widths  |
| 150 deliberately damaged fonts                             | none threw, slowest 10 ms | 141 threw, slowest 3.4 s |
| Shape and outline 40 characters                            | 1.3 ms                    | 3.3 ms                   |
| Transfer                                                   | 199K                      | 66K                      |

Ten test lines, among them small capitals, variable axes, Arabic, Hebrew, Devanagari and mixed directions, were set by the prototype and by CSS from the same files. The widths agree within 0.03 px at 60 px in Chromium, Firefox and WebKit.

- **It runs on the main thread and answers at once.** Fitting a title measures many candidate lines for each key pressed, and layout, selection boxes and drawing all need the same answer in the same frame. Glyph outlines are cached per font instance. The engine and the fonts are loaded first, then evaluation is synchronous.
- bidi-js 1.1.0 (MIT) gives embedding levels. HarfBuzz mirrors brackets itself, so its mirrored characters are not used.
- Line breaking is not part of either and is written here.
- Text is entered in a real text field over the canvas. `EditContext` is missing in Firefox, and a caret drawn on a canvas is not accessible.
- Characters the chosen font lacks come from Noto fonts loaded when needed. No text is left to system fonts, so every format carries outlines.

## Joined outlines: Clipper

Variable fonts draw letters from parts that lie over each other, and letters of a script run into their neighbours. Filled, nobody sees it. With an outline the hidden edges show. clipper2-ts 3.0.1 (BSL-1.0) unites the shapes. It works with straight lines, so each point remembers the curve it came from, and the curves are put back afterwards (`src/scene/unite.ts`). It is used only for text that has an outline: for the parts of each letter, and for whole words in scripts that run on or where “Join letters” is on.

## PDF: our own writer, extended

pdf-lib has had no release since 2021 and lacks shadings and transparency groups. jsPDF has no blend modes, and svg2pdf.js loses overprint. A prototype wrote opacity, blends, clips, images with alpha, gradients, nested groups and page boxes, passed `qpdf --check` and was drawn correctly by poppler. Output is plain RGB: no CMYK, no ICC profile, no PDF/X.

## Imported SVG: read into our own paths

A hostile test file passed through DOMPurify 3.5.2 with its SVG profile ran no script but still made three requests to other servers. Our own reader walks an inert document, keeps an allowlist of shapes and attributes, and yields paths that all four outputs can draw. svgpath 2.7.3 (MIT) handles arcs and relative commands. What was left out is shown to the person.

## Storage and colour

- `idb` 8.0.4 (ISC, 1.3K) over IndexedDB. Dexie (30K) adds live queries and indexes that a few stores read by key do not need.
- `culori/fn` 4.0.2 (MIT, 7.3K) for OKLCH, gamut mapping and interpolation. Color.js was twice as large and half as fast with the same results. Documents keep hex. Gradients in OKLCH are expanded into sRGB stops, so all outputs match.

## Font files

Every font is shipped as its foundry published it, whole, only packed as **WOFF2**.

- 106 of the 318 candidate families reserve their name. The OFL FAQ (2.2) does not count plain WOFF2 packing as a modification, but it does count subsetting (2.6). Whole files therefore keep their names, and nobody's font has to be renamed.
- The Fontsource files have lost most typographic features. The originals have them all.
- The candidates are 265 MB before packing. A GitHub Pages site may be 1 GB. The heaviest files (large CJK sets, colour experiments) are left out of the build by a limit for each family, and a family keeps at most the styles that posters need.
- HarfBuzz reads neither WOFF format, so WOFF2 needs a decoder of 124K (woff2-encoder 2.0.0, MIT), fetched once. In return each font is 11K to 219K smaller than gzipped TTF, which pays off after three to five families, and preset pictures alone open more than that. Imported fonts need the decoder in any case.
- The decoder runs in a worker of its own (`src/fonts/woff2.ts`). It evaluates functions that it writes as text, which the content policy of the page forbids, and the page needs no exception this way. Tests put the decoder in place directly.
- The loader looks at the first bytes of a file and accepts TTF, OTF, WOFF and WOFF2, so the choice can be reversed.
