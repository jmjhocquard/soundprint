# 8. One scene, five kinds of file

The document is turned into a scene: outlines, fills, pictures and textures at fixed places. The canvas, PDF, SVG and pixel files all draw that same scene, with the same code for tracing marks. No format has a drawing of its own that could drift away from the others.

## What each file is

| File | How it is made                                                                                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF  | Written here. Shapes, letters as outlines, gradients, blend modes, transparency groups, clips, page boxes for trim and bleed, crop marks outside the bleed                                              |
| SVG  | Written here. A group for each object and each ink, named after it. Only paths and embedded pictures: no fonts, no scripts, no addresses                                                                |
| PNG  | Drawn on a canvas in bands and packed here, so 12,000 pixels do not need one canvas of that size. The resolution is written into the file                                                               |
| JPEG | Drawn in the same bands onto one canvas of the full size, then packed by the browser. A size the browser has no canvas for is refused. Always on paper or white, because the format has no transparency |
| WebP | Like JPEG, with transparency. Offered only where the browser really makes one: some answer with a PNG instead                                                                                           |

## Choices that are not obvious

- **Letters are always outlines.** A file then looks the same everywhere, and no font has to be passed on. The words can no longer be edited in a drawing program.
- **A purpose first, settings second.** "A print shop" or "Posts and messages" sets everything at once. Each setting can still be changed.
- **RGB only.** A browser has no colour profiles of presses. A conversion made without the right one is worse than the one a print shop makes. The panel and the guide say so.
- **An export is refused rather than wrong.** A font that did not load, a missing picture or a sound that is not there stops the export with a message that names it.
- **Vectors have limits, and the panel names them.** Textures and pictures stay pixels in a PDF and an SVG. Pictures with fewer than 150 pixels to the inch are pointed out.
- **A size stays a place in the list** ("for print"), so it means the same after the sheet has changed. A size of one's own is the longer side in pixels.

## Left out

- TIFF, PSD and CMYK files. Each would need a library or a format writer larger than the rest of the exports, for something a print shop can do from the PDF.
- AVIF: few browsers can write it.
- PDF/X. It asks for an output profile, see above.
