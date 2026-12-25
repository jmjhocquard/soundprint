import decompress from 'woff2-encoder/decompress';
import { woff2 } from '../../src/fonts/woff2.ts';

/** Node has no workers of the kind a page has, so tests unpack fonts where they are. */
woff2.unpack = async (bytes) => {
  try {
    return new Uint8Array(await decompress(bytes)).buffer;
  } catch {
    return null;
  }
};
