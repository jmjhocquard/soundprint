# Design System: Soundprint

The values live in `:root` of `src/styles.css`. This page says what they are for.

## Overview

**Creative North Star: "The job ticket"**

A print shop pins a ticket to every job: the size, the paper, the inks, what to do with it. The column at the right of the studio is that ticket, and the sheet it belongs to lies on the bench beside it. The recording is printed along the top edge of the same paper. The passage you choose runs down from it into the sheet, so the sound and the poster are one object.

The studio has no colour of its own. Panels are a true grey, because colours have to be judged on them. All colour comes from the open sheet: change its palette and the strip, the bench and every mark change with it.

**Key characteristics:**

- One vertical axis in the panels: names at the left, values from 92 px on.
- What a control does shows in what it is made of.
- The content is the control: a font is shown in its own letters, an ink as a bar of itself, a preset as the sheet it would make.
- Everything is said once.
- Height belongs to the sheet.

## Colors

A neutral grey studio, lit by one ink of the open sheet.

### Neutral

- **Panel** (#fafafa): panels, dialogs, popups. **Shell** (#f2f2f1): the ground behind them.
- **Well** (#e6e6e5): under segments, and under what is pointed at. Nothing else lies on grey.
- **Edge** (#767675): outlines and rules of things that can be used. **Line** (#d3d3d2): divides, and is never the only sign of a control.
- **Ink** (#161616): words, and the solid ground of what commits. **Soft** (#5b5b5a): words that can be skipped.
- **Alert** (#a82318): failures only.

### Lent by the sheet

`src/studio/plates.ts` works these out from the palette of the document and `usePlates.ts` puts them on the page:

- `--paper`, `--words`: the ground of the strip, and words that can be read on it.
- `--accent`, `--on-accent`: the ink that marks what is chosen, and words on top of it.
- `--bench`, `--on-bench`: a middle tone that leans towards the paper, and words on it.

### Named rules

**The one ink rule.** What is chosen, open or set is in the ink of the sheet: a tab, a segment, a layer, the filled part of a fader. `--accent` is only sure to reach 3:1 on the panel greys. Use it for fills, bars and lines, never for words.

**The black rule.** Solid black is for Play, Export, and the last button of a dialog. If two things on one screen are solid black, one of them is wrong.

## Typography

**Font:** Archivo Variable, with its width axis. Hierarchy comes from width and weight, less from size.

- **Heading** (650, wide, 20 px): the name of a collection in a library.
- **Title** (650, wide, 14 to 17 px): panels, dialogs, what is selected.
- **Group** (650, wide, 13 px): a group of settings.
- **Label** (400, 13 px) and **Value** (500, 13 to 14 px, tabular figures): the two weights that tell a name from what it is set to.
- **Caption** (400, 12 px): under pictures. 11 px only for rulers and the names of the registers.

Sentences are in sentence case. No capitals with tracking, no labels above headings.

## Layout

- The window is a header of 48 px, the strip of the sound (100 px), the bench, and one column at the right with presets or layers above and settings below.
- The upper panel takes what it needs, at most 46 % of the column, and ends under a whole row of presets.
- The sheet gets every pixel of height that is left. Hints and messages stand beside it where there are 200 px to spare.
- Below 900 px a dock of five parts replaces the column. A panel opens under the sheet, or beside it on a phone held sideways, and the sheet stays in sight.
- Libraries (presets, fonts, a series) are rooms of their own and take the whole window. What holds little (documents, one sheet of a series, questions) is as large as its content.

## Elevation & Depth

Flat. Popups and small dialogs have an outline of 1 px in ink and no shadow. Two shadows exist, and both are paper: the sheet on the bench, and a line of 12 % black around small sheets, so that white paper ends somewhere.

## Shapes

Corners are 2 px everywhere. Round things are Play and the handle for turning. No box lies in another box.

## Components

- **Typed:** stands on a rule of 1 px, without a ground. While it is typed in, the ground turns white. In a search field the rule gets heavier.
- **Picked from a list:** plain words with an arrow, a grey ground when it is pointed at or open.
- **Done:** an outline of 1 px. What cannot be undone asks first; everything else offers Undo.
- **Segments:** the only control on a grey well. The chosen one is white with 3 px of the sheet's ink at its foot.
- **Fader:** name and number above, a track of 3 px over the whole width. A tick shows where it started. The arrow that puts it back appears when it is pointed at, and is always there on touch screens.
- **Ink:** a bar of the colour, with its name and its code on it. A press opens the mixer, which shows the colour as it was beside what it has become.
- **Preset, layout, document:** the picture itself, without a mat. A frame closes in on the one in use.
- **Group:** a heading that folds. Folded, it says what it is set to. A group that is alone in its part has no visible heading.
- **Message:** says what happened, and holds the way out: Undo, Choose another, Try again.

### Motion

| Token     | Time   | Use                                                           |
| --------- | ------ | ------------------------------------------------------------- |
| `--quick` | 100 ms | an answer to the hand: hover, press, a switch, leaving        |
| `--move`  | 160 ms | a part that changes its place: folds, popups, frames          |
| `--enter` | 200 ms | what comes in: libraries, dialogs, messages, the ink of a tab |

All use `--out`, `cubic-bezier(0.23, 1, 0.32, 1)`. Popups grow from what opened them, and do not move at all when a key opened them.

**The still sheet rule.** Never animate what changes the size of the bench: the column, the strip, the panel of a phone. The sheet would be drawn again in every frame.

With reduced motion set, every duration is 0.

## Do's and Don'ts

### Do:

- **Do** put the value of a new setting on the 92 px axis.
- **Do** give every target 24 px with a mouse and 44 px under a finger.
- **Do** let a control show its content before its name.
- **Do** write what a control does as its hint, not as a sentence in the panel.

### Don't:

- **Don't** put a grey box around a field, a button or a picture.
- **Don't** repeat a name that is in sight already.
- **Don't** give the studio a colour of its own.
- **Don't** use a bar down one side of a box, a badge, a gradient, a glow or a blurred panel.
