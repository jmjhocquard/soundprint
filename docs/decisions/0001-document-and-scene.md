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

Artwork is generated in a worker, always at the origin of its own frame, and cached by what it depends on: the shape of the frame counted in line units, never position. Moving, turning or scaling an object together with its line unit changes its matrix and generates nothing. Changing the frame alone generates again at the same line weight.

## Changing the page

Three strategies, chosen by the person:

- **Scale**: centres keep their relative place, and sizes follow the ratio of the short sides. Every page has one such scalar, so any way there and back is exact.
- **Pin**: each object keeps its distance to the edges or centre lines it is pinned to.
- **Reflow**: objects still under automatic layout are arranged again for the new page. Objects placed by hand, or opted out, are pinned instead.

None of the three can be undone by arithmetic. Measured with 20,000 random placements and ten round trips each, floating point changed the last bits of 10% of scaled centres, 35% of scaled sizes and 37% of pinned positions, by at most 2e-13 mm. That is invisible, but the document would no longer be the same document.

So the document remembers, for each page shape it has had, where every object was and where the change put it. Going back restores the earlier placement of every object that was not edited in between. Repeating a round trip any number of times gives the same document, and a property test with random placements and awkward ratios holds this.

## Automatic layout

Layouts of 1.x become arrangers: given a page and the objects with a role (`art`, `title`, `credits`, `facts`), they return placements.

These placements are worked out when the document is evaluated and are not stored. The document only says which layout it uses and which objects follow it. A longer title, a font that arrives late or a new page therefore never leaves a stale position behind, and Reflow of an automatic object has nothing to drift. An object leaves automatic layout as soon as its placement is edited by hand: the placement it had at that moment is written into the document, and the edit applies to it. It can be put back.

## Old links

A 1.x link is read by the 1.x reader and turned into a document with the same picture.

"The same picture" is defined by `tests/fixtures/sheets-1.1.jsonl`: the artwork frame and the bounds of every word and rectangle, recorded from the 1.1.0 code for 759 sheets (23 presets, 11 page shapes, 3 sets of words). Bytes cannot be compared, because artwork is now generated at the origin and placed by a matrix. The converter is compared with these records while the 1.x typesetter still sets the words. The text engine changes after that, as a step of its own with its own comparison, so a difference always has one cause.
