# Development

You need Node 22.13 or newer and [pnpm](https://pnpm.io) 11.

```sh
pnpm install
pnpm dev        # http://localhost:4332/soundprint/
```

| Script          | What it does                                            |
| --------------- | ------------------------------------------------------- |
| `pnpm dev`      | Development server                                      |
| `pnpm build`    | Type check and production build into `dist/`            |
| `pnpm preview`  | Serves the production build                             |
| `pnpm lint`     | Biome check. `pnpm format` also fixes what it can       |
| `pnpm test`     | Unit tests (Vitest)                                     |
| `pnpm test:e2e` | Browser tests against the production build (Playwright) |
| `pnpm check`    | All of the above checks in order                        |

Before the browser tests, run `pnpm build`, and once `pnpm exec playwright install chromium firefox webkit`. Some of them compare a PDF with the screen and need `pdftoppm` from Poppler. Firefox needs a sound output, real or virtual, to pass the playback tests. Set `SITE_URL` to run the browser tests against a deployed copy.

To host the studio under another path, change `base` in `vite.config.ts`.

## Tests

- **Unit** (`tests/`): the analysis against signals whose answer is known, every form with ordinary and with extreme sounds, every setting at both ends, every layout at every size, documents damaged at random, and the bytes of the files.
- **Pinned**: sheets from version 1.1 are recorded number by number (`tests/classic.test.ts`), and so is what every form draws (`tests/artwork-pinned.test.ts`). A change to either has to be meant.
- **Browser** (`e2e/`): the production build under its real path, in Chromium, Firefox and WebKit, and on an emulated phone. An unexpected message in the console fails a test. Exported files are compared with the sheet on the screen.

## Adding a family of drawing

1. Write a module in `src/art/families/`. A family has a name, a sentence that says what it shows, one or more forms, and settings with their ranges. Its `draw` gets the measurements, the frame and the settings, and returns layers of lines, dots or shapes, each mark with the moment it belongs to.
2. Use the random generator it is given, never `Math.random`.
3. List it in `src/art/families.ts`. The picker, the inspector, settings that follow the sound, series and the general tests take it from there.
4. Look at it with quiet, loud, short and empty sounds, in a very wide and a very tall frame.

A preset, a layout or a palette is an entry in a list: `src/presets/library.ts`, `src/doc/compositions.ts` and `src/doc/palettes.ts`.

## Fonts

`scripts/fonts/` builds the catalogue: it fetches each family at a fixed commit, checks its licence, packs the files as WOFF2 without changing them and writes [the list of fonts](fonts.md) and `public/fonts/manifest.json`. It is only needed to change the catalogue. The packed files are part of the repository.

## Licences

`node scripts/licences.ts` writes `public/third-party-licenses.txt` from what the site ships. Run it after a change of dependencies.

## Pictures

`node scripts/screenshots.ts` takes the pictures of the README from a running `pnpm preview`, by pressing what a person presses.

## Releases

`.github/workflows` checks every pull request and every push to `main`, and deploys `main` once all checks pass. A release is a version in `package.json`, an entry in the [changelog](../CHANGELOG.md) and a tag.
