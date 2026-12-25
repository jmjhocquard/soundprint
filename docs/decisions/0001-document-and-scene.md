# 1. One document, one scene, four outputs

Status: accepted for 2.0. Replaces the fixed templates of 1.x.

## Document

A document is plain JSON with a `version`. It holds the page, a palette, guides, the sound's name and analysis range, and a tree of objects: `art`, `text`, `shape`, `image`, `group`. Undo, saving, copying, links and export all use this one value. Nothing about the screen is in it.

- **One unit.** Every length is in millimetres. Pixel formats are the same thing at 96 pixels to the inch, so 3840 px is exactly 1016 mm. The unit people see is a display choice.
- **Placement, not matrices.** An object stores its centre, width, height, rotation and flips. Matrices are worked out when drawing. A gesture is always computed from the state at its start, so repeated edits cannot drift.
- **Groups own no geometry.** Children keep page coordinates, and a group's box is worked out from them. Moving a group moves its leaves. Opacity, blending and clipping belong to the group. A placement has no shear, so a selection or group with a turned member (other than by quarter turns) can only be resized in proportion.
- **Colours by reference.** A paint is a palette slot, a literal colour or a gradient. Changing the palette recolours what refers to it.

## Four kinds of coordinates

1. Page: millimetres, origin at the top left of the trimmed sheet.
2. Artwork: the frame of one `art` object, with its corner at the origin. Each artwork object stores its line unit in millimetres, and one line unit is always 3 artwork units. Families do not know where they are on the page or how large it is.
3. View: screen pixels, from zoom and pan. Never stored.
4. Output: pixels or points, from the physical size and the resolution.

## Scene

`evaluate(document, resources)` gives a scene: an ordered tree. Leaves hold outlines, artwork layers or pictures, each with a matrix. Branches exist only where a group is not plain (opacity below 1, a blend, a clip) and are put together on their own before they meet what is below: a second canvas, a `<g>` in SVG, a transparency group in PDF. Canvas, PNG, SVG and PDF draw scenes and nothing else.

An ink mixes with whatever is below it. Whether it would vanish is judged against the page's paper colour, as in 1.x, and an artwork object can switch overprint off. Guides, handles and selection are not in it, so they cannot be exported.

`evaluate` (`src/scene/evaluate.ts`) never waits and draws no artwork itself. It returns the scene, every object as the layout and its own text leave it, the artwork that still has to be drawn, and notices: words that overflow, characters or fonts that are missing, objects wholly off the sheet. Artwork that is not ready is stood in for by what the object showed last, stretched into its frame.

The inks of an artwork are clipped to its frame one by one. Clipping them as a group would isolate them from the paper they mix with. For the same reason an artwork's own opacity goes to each ink, and a blend mode chosen for the artwork replaces what its inks would do by themselves.

Artwork is generated in a worker, always at the origin of its own frame, and cached by what it depends on: the shape of the frame counted in line units, never position. Moving, turning or scaling an object together with its line unit changes its matrix and generates nothing. Changing the frame alone generates again at the same line weight.

## Drawing a scene

`src/output/` holds one writer for each format: `canvas.ts`, `png.ts`, `svg.ts` and `pdf.ts`. What they have to agree on is in `trace.ts`, and the pixels of pictures and paper textures in `rasters.ts`.

- **Put together on its own.** A group, an ink with lines of several widths that mixes or is seen through, and a stroke with a gradient are the same case: drawn apart, then laid down as one thing. Canvas uses a second canvas no larger than what is seen of it, SVG a `<g>`, PDF a transparency group. A group that would look the same without it is drawn straight onto the page.
- **Masks count coverage**, not colour. A mask that is one solid outline becomes a clipping path, which other programs can edit. Any other becomes a soft mask, whose contents SVG and PDF get in white.
- **Mixing stands on the element itself** in SVG, never on a group around it, or the paper would be shut out.
- **Line widths** are rounded to a quarter of an artwork unit, a twelfth of a line unit, so that lines share paths. 1.x rounded to a quarter of a sheet unit, so an old link can differ from 1.1 by half a step.
- **Coordinates** are rounded to what the page needs: artwork within a hundredth of a millimetre, letters and shapes within half of that, and finer on pages under 400 mm, which are often enlarged.
- **Halftones are dots**, not pixels, so they stay sharp. Paper textures are one tile of 1024 pixels that repeats without a seam, the same for the same seed in every format.
- **PNG is written by our own encoder**, a band of 1024 rows at a time. A large print does not depend on the largest canvas a browser allows, and the file says how large the sheet is.

`e2e/output.spec.ts` draws twelve awkward scenes through every format and compares pixels: SVG and PNG with the canvas in Chromium, Firefox and WebKit, PDF with the canvas through Poppler. Ten faults planted on purpose, such as an ink out of register, a pattern in the wrong place or a group that shuts the paper out, each made it fail.

## Documents from outside

`readDoc` (`src/doc/read.ts`) is the only way in for files, links, the clipboard and saved work. It never throws. A field that is wrong is replaced and an object that cannot be read is left out, each with a note that says where, so one bad object does not cost a person the rest. Only something that is no document at all, or one from a newer version, is refused.

- A document the app wrote comes back exactly as it was, without notes. That is tested for every preset and for one document that uses every field there is, and reading twice always gives the same as reading once.
- Limits are on what costs time or memory: objects, depth, text, page size and proportions, and how fine the lines of an artwork may be for its size.
- A picture is named, never addressed, so opening a document cannot fetch anything.
- A document that shows pictures is saved as `{ document, pictures }`, with each picture once as base64. Only PNG and JPEG are read back, and only those the document shows. They are written from their pixels, at most 4000 along the longer side, so a saved document says nothing about where or with what a photograph was taken.
- Four thousand documents damaged at random are read, saved, read again and, in part, drawn.

An artwork frame can also be dragged to any size by hand, so the last guard is in `generate`: a frame under four line units across stays empty, and one longer than thirty times its width shows a strip out of the middle of a wider drawing. Before that, several forms never finished in a sliver.

## Changing the page

Three strategies, chosen by the person:

- **Scale**: centres keep their relative place, and sizes follow the ratio of the short sides. Every page has one such scalar, so any way there and back is exact.
- **Pin**: each object keeps its distance to the edges or centre lines it is pinned to.
- **Reflow**: objects still under automatic layout are arranged again for the new page. Objects placed by hand, or opted out, first take the size of the new page by the ratio of the short sides and are then pinned to its shape. Turning a page leaves their size alone, and a poster made into a postcard still looks like the poster.

Four rules hold for all three (added 2026-12-25, after looking at a sheet in eight sizes from 40 by 40 to 2000 by 100 mm):

- A surface (texture, artwork, rectangle, or a picture that fills its frame) that reaches from edge to edge is stretched and goes on doing so. Under Scale, one that runs off a single edge stays on that edge.
- A group moves as one. Its box, on the page its parts were last edited on, decides which edge is nearest.
- A person can hold an object to an edge, the middle or both edges (`pins`). Under Scale only "both edges" makes a difference.
- What a person set stays within what the new page allows: a margin that suited a poster becomes at most a quarter of a label. The limited value is what the home remembers as `put`, so going back is still exact.

None of the three can be undone by arithmetic. Measured with 20,000 random placements and ten round trips each, floating point changed the last bits of 10% of scaled centres, 35% of scaled sizes and 37% of pinned positions, by at most 2e-13 mm. That is invisible, but the document would no longer be the same document.

So nothing is undone by arithmetic (`src/doc/page.ts`). Each object keeps one record, its **home**: the page it was last edited on, its geometry there, and what the latest page change made of it. A page change is always worked out from home, never from the page before.

- Going back to the home page gives exactly what was there. The way taken makes no difference, and repeating a trip any number of times gives the same document.
- Another strategy for the same page gives that strategy's own result, not a remembered one.
- An edit needs no bookkeeping. If an object no longer has what the last change gave it, somebody edited it, and the page it is on becomes its new home. This holds for the whole object: changing only its type size on the second page also makes that page its home.
- "Geometry" is everything a strategy may touch: placement, type size, strokes, the artwork's line unit. Margins and guides of the page go through the same function.
- There is one record for each object, however many pages it has seen.
- An object under automatic layout has no home of its own. Scale and Pin take it out of the layout, starting from where the layout had put it. Going home puts it back. What the layout had written into it is remembered with its home (`given`) and taken back too, except where a person has changed it since.

A property test walks at random over eight pages, the three strategies and edits, and compares every step with one direct change from the last edit.

## Automatic layout

Layouts of 1.x become arrangers: given a page and the objects with a role (`art`, `title`, `artist`, `note`, `fact`, `panel`, `frame`), they return a patch for each object: its placement and, for words, how they are set (type size, wrapping, number of lines, colour), or that it is hidden.

Title, artist, note and every measured figure are text objects of their own. A figure is a text with a field in it, such as `Peak {peak}`. A layout with a table sets the figures it knows as label, tab, value, and leaves a text alone that a person has changed.

These placements are worked out when the document is evaluated and are not stored. The document only says which layout it uses and which objects follow it. A longer title, a font that arrives late or a new page therefore never leaves a stale position behind, and Reflow of an automatic object has nothing to drift. An object leaves automatic layout as soon as its placement is edited by hand: the placement it had at that moment is written into the document, and the edit applies to it. It can be put back.

Only edits to what the layout decides have this effect (`src/editor/adjust.ts`). Another colour or typeface leaves a title in the layout.

An object placed by hand still counts when the layout works out the others, although it does not follow. Otherwise the artwork would jump into the room of the title at the first touch. Deleting or hiding an object does give its room away.

A text that decides its own size grows away from the edge its lines start at, in its own directions, so a turned caption does not wander when its words change.

A title taken out of a layout keeps the box it filled and its number of lines. A fitted box holds everything that is printed, accents and tails included. Any other text box runs from the capitals of the first line to the last baseline, so that boxes line up with what is seen, and tails hang out below.

## Old links

A 1.x link is read by the 1.x reader and turned into a document with the same picture.

"The same picture" is defined by `tests/fixtures/sheets-1.1.jsonl`: the artwork frame and the bounds of every word and rectangle, recorded from the 1.1.0 code for 759 sheets (23 presets, 11 page shapes, 3 sets of words). Bytes cannot be compared, because artwork is now generated at the origin and placed by a matrix. The converter (`src/doc/classic.ts`) is compared with these records in 1.x sheet units (`tests/classic.test.ts`), with HarfBuzz reading the very font files 1.1.0 shipped. There is no step in between with the old typesetter: with the same files, a difference can only come from the engine or from the arrangement, and the bounds of each word tell the two apart.

The comparison goes through `evaluate` and reads the scene, so it covers what is drawn and not only what the layout intended. It is made twice for each sheet: as converted, and again after every object was taken out of the layout and the document was saved and read back.

All 759 agree within the rounding of 1.1 itself: outlines to a hundredth of a unit, records to a tenth. Titles in Gloock need another hundredth of an em, because the old typesetter kerned a few pairs that HarfBuzz and browsers do not. 1.1 never joined letters such as f and i, so converted links turn ligatures off.

This was measured with the font files of 1.1. It has to be repeated with the files of the 2.0 library.

The records say nothing about the artwork inside its frame. That needs a test of its own: every family and form, generated in the 1.1.0 frame and at the origin, has to give the same points once moved and scaled (`tests/artwork-origin.test.ts`). Eddies also reads its noise at the place its frame had, so converted artwork carries that place as `offset`: it follows the layout, and becomes fixed when the artwork is moved by hand. Line widths need a tolerance of their own: they are rounded to a quarter of a unit when drawn, and that unit is no longer the same size as in 1.x on pages that are not square.
