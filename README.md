# Soundprint

**Give sound a physical shape.**

Soundprint draws posters and record sleeves from the sound in an audio file. Open a track, a field recording or a voice memo, choose a way of drawing it, and save a PDF for the printer, an SVG to edit or a PNG. Everything runs in your browser.

**[Open the live app](https://jmjhocquard.github.io/soundprint/)**

![Soundprint on a desktop screen: a poster in the middle, six families of artwork on the left, settings on the right, and the waveform underneath](docs/screenshots/desktop.png)

<p>
  <img src="docs/screenshots/tablet.png" height="420" alt="Soundprint on a tablet: the poster on top, artwork and settings side by side below" />
  <img src="docs/screenshots/mobile.png" height="420" alt="Soundprint on a phone: the poster stays in view above the settings" />
</p>

## Six ways to draw a sound

|                                                                         | Family     | What it shows                                                                                                                      |
| ----------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/artwork/strata.png" width="150" alt="A Strata poster" /> | **Strata** | Stacked profiles of the sound, each hiding what is behind it. A line can be a moment, bass to treble, or a register, start to end. |
| <img src="docs/artwork/orbit.png" width="150" alt="An Orbit poster" />  | **Orbit**  | Time wound around a centre, as a spiral, as rings of pitch or as spokes.                                                           |
| <img src="docs/artwork/raster.png" width="150" alt="A Raster poster" /> | **Raster** | The spectrogram as a print: halftone, engraving, contour map, zebra or test card.                                                  |
| <img src="docs/artwork/field.png" width="150" alt="A Field poster" />   | **Field**  | Lines that bend around events: whirlpools at each attack, growth rings, folded cloth.                                              |
| <img src="docs/artwork/score.png" width="150" alt="A Score poster" />   | **Score**  | What repeats, what changes and when: arcs between moments that sound alike, a weave of comparisons, bars of pitch.                 |
| <img src="docs/artwork/phase.png" width="150" alt="A Phase poster" />   | **Phase**  | The wave itself, left channel against right, as an oscilloscope draws it.                                                          |

Each family comes with three to five presets, 23 in all. Every one is a starting point: change the form, the geometry, the colours, the words, the layout or the format.

## What you can do with it

- **Listen while you look.** Play the sound, drag the passage you want, and watch the sheet print itself in time. Seek anywhere, forwards or back.
- **Vary it.** A variation number nudges the settings of a preset. The same number always gives the same sheet.
- **Set the words.** Title, artist and note in six typefaces and seven layouts, with the measurements of the sound if you want them.
- **Choose the colours.** Twelve palettes or your own four colours. Inks can follow pitch, level or section, and can overprint like real ones.
- **Export what you see.** Vector PDF at the real sheet size, SVG with one group per ink and outlined type, or PNG at 2000, 4000 or 6000 px on the longest side, with or without the paper. Six formats, portrait or landscape.
- **Undo anything,** and share the settings as a link. The link holds the settings and the words. It never holds the sound.
- **Use the keyboard.** <kbd>Space</kbd> plays, <kbd>Ctrl</kbd> or <kbd>Cmd</kbd> + <kbd>Z</kbd> undoes, arrow keys move every slider and choice. Point at a control, or hold it on a touch screen, to read what it does.

It opens on a finished sheet. The three built-in pieces, _Ballast_, _Tidewater_ and _Glasswork_, are original sound computed in code when they are first needed.

## Privacy

Your audio is read, decoded, measured and played on your device. There is no upload, account, analytics or server. The app keeps the measurements it draws from and a reference to the file for playback, until you open another one or close the page.

A settings link puts your title, artist and note in the address after the `#`. Browsers do not send that part to a server, but whoever has the link can read it.

## What is measured

| Measurement   | How                                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Peak and RMS  | Largest sample in any channel, and energy averaged over all channels. Channels are never summed as signals, so opposite phases cannot cancel. |
| Spectrum      | 96 bands from 33 Hz to 16.7 kHz over 2048 moments, down to 66 dB below the loudest.                                                           |
| Pitch classes | Spectral peaks from 127 Hz up, folded into the 12 notes of the octave. Lower notes sit too close together to tell apart.                      |
| Attacks       | Peaks in spectral change that stand clear of their surroundings, with their level, pitch and place between left and right.                    |
| Pulse         | A steady beat, when one stands out. It can be half or double what you would tap, so it is only a guide.                                       |
| Sections      | Moments where the character of the sound changes.                                                                                             |
| Stereo        | Balance and correlation, and short passages of the raw wave for Phase.                                                                        |

The same file and settings give the same sheet. The one source of chance, a random seed, comes from the sound itself and the variation number.

It does not name keys, chords, instruments or genres, and does not pretend to.

## Limits

- **Size:** files up to 120 MB, 10 minutes, and 256 MB once decoded. The browser needs up to about 500 MB of memory for a moment while it reads ten minutes of stereo, which can be too much for an older phone.
- **Checked before decoding:** size, length and channel count. Channel counts are read from WAV, FLAC, Opus and Vorbis files. Other formats are taken as stereo and checked again once decoded.
- **Formats:** WAV and MP3 work in current browsers. FLAC, Ogg, Opus and AAC depend on yours. A browser can sometimes measure a file that it cannot play.
- **Resampling:** WAV files from 8 to 48 kHz are measured at their own rate, and higher rates at 48 kHz. Other formats are decoded at 44.1 kHz, which can move a peak by a fraction of a decibel.
- **Attacks:** hits buried in noise as loud as they are get missed, and so do very soft pure tones.
- **Cancelling** drops the result at once, but browsers cannot stop a decode that has started. The next file waits for it, so decodes never pile up.
- **Type:** Latin scripts are set in the fonts here and export as outlines. Other characters (Cyrillic, Japanese, Arabic, emoji) print in a system font, stay live text in an SVG, and cannot go in a PDF. The app says so when it happens.
- **Colour:** files are RGB. Overprint uses blend modes, which printers may convert differently from the screen. An ink that would vanish when mixed with the paper prints solid instead.
- **Tested** in Chromium, Firefox and WebKit on Linux, with phone and tablet sizes emulated. Not tested on physical phones or in Safari itself.

## Run it yourself

You need Node 22.13 or newer and [pnpm](https://pnpm.io) 11.

```sh
pnpm install
pnpm dev        # http://localhost:4332/soundprint/
```

| Script                      | What it runs                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`                  | Development server                                                                                                                               |
| `pnpm build`                | Type check and production build into `dist/`                                                                                                     |
| `pnpm preview`              | Serves the production build                                                                                                                      |
| `pnpm lint` / `pnpm format` | Biome check, or check and fix                                                                                                                    |
| `pnpm test`                 | Unit tests (Vitest)                                                                                                                              |
| `pnpm test:e2e`             | Browser tests against the production build (Playwright). Run `pnpm build` first, and `pnpm exec playwright install chromium firefox webkit` once |
| `pnpm check`                | All of the above checks in order                                                                                                                 |

Firefox needs a sound output, real or virtual, to pass the playback tests. Set `SITE_URL` to run the browser tests against a deployed copy. To host the app under another path, change `base` in `vite.config.ts`.

[How it is built](docs/architecture.md) describes the code. [What changed](CHANGELOG.md) lists the releases.

## Credits

- **Typefaces,** all under the SIL Open Font License and served through [Fontsource](https://fontsource.org): Big Shoulders Display, Fragment Mono, Gloock, Grenze Gotisch, IBM Plex Sans, Martian Mono, Schibsted Grotesk and Unbounded.
- **Code:** [React](https://react.dev), [Base UI](https://base-ui.com), [Phosphor Icons](https://phosphoricons.com), [opentype.js](https://github.com/opentypejs/opentype.js), [fft.js](https://github.com/indutny/fft.js), [d3-contour](https://github.com/d3/d3-contour) and [simplex-noise](https://github.com/jwagner/simplex-noise.js).
- Licences of everything the site ships: [third-party-licenses.txt](public/third-party-licenses.txt).

## Licence

[MIT](LICENSE)
