import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PictureError, PictureStore } from '../src/studio/pictures.ts';

/** Every file is a picture of 4000 by 4000, which says so without holding the pixels. */
const SIDE = 4000;
beforeEach(() => {
  vi.stubGlobal('createImageBitmap', async () => ({ width: SIDE, height: SIDE, close() {} }));
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage() {},
        getImageData: (_x: number, _y: number, width: number, height: number) => ({
          ...{ width, height, data: new Uint8ClampedArray([0, 0, 0, 255]) },
        }),
      }),
      toBlob: (done: (file: Blob) => void, type: string) => done(new Blob(['x'], { type })),
    }),
  });
});
afterEach(() => vi.unstubAllGlobals());

const file = (name: string) => new Blob([name], { type: 'image/png' });
const album = (name: string, count: number) =>
  Array.from({ length: count }, (_, i) => [`${name}${i}`, file(`${name}${i}`)] as const);
const missing = (store: PictureStore, all: readonly (readonly [string, Blob])[]) =>
  all.filter(([name]) => !store.get(name)).map(([name]) => name);

describe('pictures of a document that takes the place of another', () => {
  it('all come, however much room the one before it takes', async () => {
    let open: readonly (readonly [string, Blob])[] = album('a', 7);
    const store = new PictureStore(() => open.map(([name]) => name));
    await store.restore(open);
    const next = album('b', 7);
    await store.restore(next);
    expect(missing(store, next)).toEqual([]);
    // It is still open, and stays so when the other one cannot be opened after all.
    expect(missing(store, open)).toEqual([]);
    const before = open;
    open = next;
    store.tidy();
    expect(missing(store, next)).toEqual([]);
    // Two documents of 112 million pixels do not fit into 200 million.
    expect(missing(store, before).length).toBeGreaterThan(0);
  });

  it('have a limit of their own', async () => {
    const store = new PictureStore();
    const many = album('c', 14);
    await store.restore(many);
    // Twelve of 16 million pixels make 192 million.
    expect(missing(store, many)).toEqual(['c12', 'c13']);
  });
});

describe('a picture that is added', () => {
  it('is refused when the open document has no room for it', async () => {
    const open = album('a', 12);
    const store = new PictureStore(() => open.map(([name]) => name));
    await store.restore(open);
    await expect(store.add(file('one more'))).rejects.toThrow(PictureError);
    expect(missing(store, open)).toEqual([]);
  });
});
