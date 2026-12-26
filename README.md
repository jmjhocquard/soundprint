# Soundprint

**Posters and record sleeves, drawn from sound.**

Open a track, a field recording or a voice memo. Soundprint measures it, draws it, and gives you a studio to turn the drawing into a finished sheet: type, colour, layout, print finish. Save it as a PDF for the press, as an SVG, a picture or a film. Everything happens in your browser.

**[Open the studio](https://jmjhocquard.github.io/soundprint/)** · [Guide](docs/guide.md) · [What changed](CHANGELOG.md)

![The studio on a desktop screen: a poster hanging from the sound that is printed along the top, with its presets and settings in a column on the right](docs/screenshots/desktop.png)

## Drawn from the sound

Every line comes from something in the recording. There are 26 families of drawing with 59 forms between them, and each one reads the sound in its own way. The same file and settings always give the same sheet.

![Ten posters made with Soundprint, each from a preset](docs/screenshots/gallery.png)

Any setting of a drawing can follow what happens in the sound: loudness, bass, treble, brightness, attacks, stereo width, noise, repetition. A sentence tells you what it does.

## Composed like a poster

- **Presets.** 105 finished designs in 20 collections, from Swiss Modernism to Underground Techno, all shown with your own sound. Keep your colours or your lettering while you try them, and save presets of your own.
- **Layouts.** 22 of them, which answer to the size of the sheet and the length of the words. Drag anything out of the layout, and put it back.
- **Objects.** Text, artwork, shapes, pictures and textures, with layers, groups, masks, blend modes, snapping, guides and undo for everything.
- **Colour.** 56 palettes, gradients, overprint, misprint, and finishes such as Risograph, screen print and newsprint. Take a palette from a picture or from the sound itself.
- **Any size.** Posters, sleeves, paper sizes, screens, or your own in millimetres, inches or pixels, with bleed and crop marks.

![The preset browser, with every preset drawn from the open sound](docs/screenshots/presets.png)

## 300 font families

All under free licences, sorted by style, job, foundry and language, and shown in your own words. Variable axes, OpenType features, text on curves. Arabic, Hebrew, Devanagari, Japanese and many other scripts are set as they should be. You can add font files of your own.

![The font browser: every typeface in its own letters, and the chosen one with the title of the sheet](docs/screenshots/fonts.png)

[The list of fonts](docs/fonts.md) names the designers, the licence and the source of each.

## Out of the browser

| File       | What you get                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------------- |
| PDF        | Shapes and letters as outlines, at the real size of the sheet, with bleed and crop marks        |
| SVG        | One named group for each object and each ink, for work in a drawing program                     |
| PNG        | Up to 12,000 pixels on the longer side, with or without the paper                               |
| JPEG, WebP | Small files for photo labs, posts and websites                                                  |
| MP4, WebM  | The sheet in motion, with its sound, where the browser can write films. Numbered PNG everywhere |
| ZIP        | A whole series: every track of an album, or versions of one track                               |

<p>
  <img src="docs/screenshots/tablet.png" height="420" alt="The studio on a tablet, with the settings under the sheet" />
  <img src="docs/screenshots/mobile.png" height="420" alt="The studio on a phone: the sound in one line at the top, and the poster hanging from it" />
</p>

It works on phones and tablets too, with a finger, a mouse or only a keyboard.

## Privacy

There is no server, no account and no analytics. Your audio, fonts and pictures are read on your device and stay there. Documents are kept in the storage of your browser until you delete them.

Links and saved files hold what the sheet says, **the file name of the sound** and a number worked out from its contents. They never hold the audio. The part of a link that holds the sheet is not sent to any server, but whoever has the link can read it.

## Limits

- **Audio:** up to 120 MB and 10 minutes. WAV, AIFF and MP3 open in every current browser. FLAC, Ogg, Opus, AAC and M4A depend on yours. A file that was cut off is drawn as far as it goes, and you are told.
- **Measurements** are honest about what they cannot know. Tempo is an estimate that can be half or double what you would tap. Keys, chords, instruments and genres are not named. [What is measured, and how well](docs/analysis.md)
- **Colour** is RGB in every file. A print shop converts it, and strong colours can lose some of their force. There is no CMYK and no PDF/X.
- **Pictures and textures** stay pixels in a PDF and an SVG. The export panel says so.
- **Vertical** setting of Japanese and Chinese is missing.
- **Films** need a browser with WebCodecs.
- **Tested** in Chromium, Firefox and WebKit on Linux, with phone and tablet sizes emulated. Not tested on physical phones or in Safari itself.
- **Screen readers:** everything has names and roles, the sheet describes itself, and all of it works from a keyboard. That is checked by tests, not yet by somebody who uses a screen reader every day. [Reports](https://github.com/jmjhocquard/soundprint/issues) are welcome.

## Run it yourself

You need Node 22.13 or newer and [pnpm](https://pnpm.io) 11.

```sh
pnpm install
pnpm dev        # http://localhost:4332/soundprint/
```

`pnpm check` runs every check: lint, types, unit tests, build, and browser tests in Chromium, Firefox, WebKit and on an emulated phone. The build is a folder of static files. [Development](docs/development.md) explains the rest, [how it is built](docs/architecture.md) describes the code, [the design system](DESIGN.md) describes the look of the studio, and [the decisions](docs/decisions) say why it is so. [Contributions](CONTRIBUTING.md) are welcome.

## Credits

- **Typefaces** by the designers and foundries named in [the list of fonts](docs/fonts.md), under the SIL Open Font License and other free licences. The files are packed as WOFF2 and otherwise unchanged. The interface is set in Archivo by Omnibus-Type, and so is the wordmark.
- **Sounds:** the three built-in pieces, _Ballast_, _Tidewater_ and _Glasswork_, are computed in code when they are first needed. Nothing is sampled.
- **Pictures** in this file are the studio's own output.
- **Code:** [React](https://react.dev), [Base UI](https://base-ui.com), [Phosphor Icons](https://phosphoricons.com), [HarfBuzz](https://harfbuzz.github.io), [bidi-js](https://github.com/lojjic/bidi-js), [fft.js](https://github.com/indutny/fft.js), [d3-contour](https://github.com/d3/d3-contour), [simplex-noise](https://github.com/jwagner/simplex-noise.js), [clipper2-ts](https://github.com/countertype/clipper2-ts), [Mediabunny](https://mediabunny.dev), [idb](https://github.com/jakearchibald/idb) and [woff2](https://github.com/google/woff2).
- Licences of everything the site ships: [third-party-licenses.txt](public/third-party-licenses.txt).

## Licence

[MIT](LICENSE)
