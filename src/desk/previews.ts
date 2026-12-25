import type { CatalogueFace, CatalogueFamily } from '../fonts/catalogue.ts';

/**
 * Fonts as the browser itself draws them, for lists and samples. What is
 * printed on the sheet never comes from here.
 */

/** More faces than this at once, and the ones used longest ago are let go. */
const MOST = 60;

interface Preview {
  names: string;
  fonts: readonly FontFace[];
  ready: Promise<unknown>;
}

const open = new Map<CatalogueFace, Preview>();
let serial = 0;

/** The CSS font family of a face, once it can be used. Rejects if the browser refuses it. */
export async function previewOf(
  family: CatalogueFamily,
  face: CatalogueFace,
  own?: ArrayBuffer,
): Promise<string> {
  let preview = open.get(face);
  if (preview) open.delete(face);
  else {
    const name = `preview-${++serial}`;
    const files = own ? [own] : face.files;
    const fonts = files.map(
      (file, i) =>
        new FontFace(
          `${name}-${i}`,
          typeof file === 'string' ? `url("${import.meta.env.BASE_URL}fonts/${file}")` : file,
        ),
    );
    for (const font of fonts) document.fonts.add(font);
    preview = {
      names: fonts.map((font) => `"${font.family}"`).join(', '),
      fonts,
      ready: Promise.all(fonts.map((font) => font.load())),
    };
  }
  open.set(face, preview);
  for (const [old, { fonts }] of open) {
    if (open.size <= MOST) break;
    for (const font of fonts) document.fonts.delete(font);
    open.delete(old);
  }
  try {
    await preview.ready;
  } catch (error) {
    // Asked for again, it is fetched again.
    if (open.get(face) === preview) open.delete(face);
    for (const font of preview.fonts) document.fonts.delete(font);
    throw new Error(`${family.name} cannot be shown.`, { cause: error });
  }
  return preview.names;
}
