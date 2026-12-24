# Soundprint

**Give sound a physical shape.**

Soundprint turns a sound file into a poster. Drop in a track, a field recording or a voice memo, pick a layout, and export a print-ready PNG or an SVG with outlined type. Everything runs in your browser.

**[Open the live app](https://jmjhocquard.github.io/soundprint/)**

![Soundprint on a desktop screen: an acid yellow poster beside a narrow column of controls](docs/screenshots/desktop.png)

<img src="docs/screenshots/mobile.png" width="300" alt="Soundprint on a phone: the poster stays in view above the controls" />

## What it does

- **Three layouts, three sleeves.** _Line_ runs time down the sheet from a hard spine. _Disc_ wraps it round an oversized circle that hangs off the edge. _Bars_ sets the sound in rows, like a paragraph, with the title as its last line.
- **Drawn from the real signal.** Peak and RMS envelopes come from the decoded PCM. Every figure on the poster (duration, channels, peak, RMS, crest) is measured.
- **Yours to set.** Title, six palettes, four shapes (1:1, 4:5, 2:3, 16:9) and five levels of detail.
- **Exports that match.** PNG at 1200, 2000 or 3000 px on the longest side, and SVG. Both are drawn from the same list of shapes as the preview.
- **Opens on a finished poster.** The demo track, _Ballast_, is original audio computed in code when the page loads.

## Privacy

Your audio is read, decoded and measured on your device. There is no upload, account, analytics or server. The app keeps only the measurements it draws from: the file bytes and the decoded samples are let go as soon as measuring ends.

## How the sound becomes a shape

| Mark                | Source                                                  |
| ------------------- | ------------------------------------------------------- |
| Line, ink           | Peak of each slice                                      |
| Line, accent        | RMS of each slice, at the same scale as the peak        |
| Disc, outward teeth | Peak of each slice                                      |
| Disc, inward band   | RMS of each slice, scaled to its loudest slice          |
| Bars, height        | RMS of each slice, scaled to its loudest slice          |
| Bars, weight        | The same RMS: the louder the slice, the heavier the bar |

- **Peak** is the largest absolute sample in any channel.
- **RMS** averages energy over all channels. Channels are never added together as signals, so opposite phases cannot cancel.
- **Scale:** marks are scaled to the loudest moment of the file, so a quiet recording still fills the sheet. The printed dBFS figures are not scaled.
- **The same file and settings give the same poster.** The analysis holds 11,520 fine slices, a number every level of detail divides exactly.

This is loudness over time. It is not a frequency spectrum.

## Limits

- **Size:** files up to 120 MB, 10 minutes, and 256 MB once decoded. Decoded audio is 32-bit float: ten minutes of 48 kHz stereo takes about 220 MB of memory while it is being measured, which can be too much for an older phone.
- **Checked before decoding:** size, length and channel count. Length comes from the WAV header or the browser. Channel counts are read from WAV, FLAC, Opus and Vorbis files; other formats are taken as stereo and checked again once decoded, so a surround AAC file can briefly use more memory than the limit.
- **Formats:** WAV and MP3 work in current browsers. FLAC, Ogg, Opus and AAC depend on your browser.
- **Resampling:** WAV files from 8 to 48 kHz are measured at their own rate, and higher rates at 48 kHz. Other formats are decoded at 44.1 kHz, which can move a peak by a fraction of a decibel.
- **Cancelling** drops the result at once, but browsers cannot stop a decode that has started. The next file waits for it, so decodes never pile up.
- **Type:** titles in Latin scripts export as outlines. Characters outside Barlow Condensed (Cyrillic, Japanese, Arabic, emoji) print in a system font and stay live text in the SVG, so they can look different on another computer. The app tells you when this happens to a title. File names printed on the poster follow the same rule.
- **Tested in Chromium only.** The app uses standard browser features, but Firefox and Safari are not part of the test suite.

## Run it yourself

You need Node 22.13 or newer and [pnpm](https://pnpm.io) 11.

```sh
pnpm install
pnpm dev        # http://localhost:4332/soundprint/
```

| Script                      | What it runs                                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                  | Development server                                                                                                                |
| `pnpm build`                | Type check and production build into `dist/`                                                                                      |
| `pnpm preview`              | Serves the production build                                                                                                       |
| `pnpm lint` / `pnpm format` | Biome check, or check and fix                                                                                                     |
| `pnpm test`                 | Unit tests (Vitest)                                                                                                               |
| `pnpm test:e2e`             | Browser tests against the production build (Playwright). Run `pnpm build` first, and `pnpm exec playwright install chromium` once |
| `pnpm check`                | All of the above checks in order                                                                                                  |

Set `SITE_URL` to run the browser tests against a deployed copy.

To host it under another path, change `base` in `vite.config.ts`.

## How it is built

```
src/audio    PCM analysis, WAV header, decoding and limits, demo synth
src/poster   options, title fitting, three layouts, composition model, type outlines
src/export   SVG text, PNG canvas, download
src/ui       React interface
```

`compose()` is a pure function from an analysis and settings to a flat list of paths, rectangles and text. The preview, `toSvg()` and `toPng()` each walk that list, and a browser test compares the exported PNG with the exported SVG. Analysis and layout have no browser dependencies, so the unit tests check them against known signals: sines, silence, impulses and phase-inverted stereo.

React, Vite, strict TypeScript, [Base UI](https://base-ui.com) for the sliders and radio groups, hand-written CSS, and [opentype.js](https://github.com/opentypejs/opentype.js) for type outlines.

## Credits

- [Barlow Condensed](https://github.com/jpt/barlow) by Jeremy Tribby and [IBM Plex Mono](https://github.com/IBM/plex) by IBM, both under the SIL Open Font License, served through [Fontsource](https://fontsource.org).
- Licences of everything the site ships: [third-party-licenses.txt](public/third-party-licenses.txt).

## Licence

[MIT](LICENSE)
