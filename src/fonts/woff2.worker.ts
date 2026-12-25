import decompress from 'woff2-encoder/decompress';

export interface Woff2Message {
  id: number;
  bytes: ArrayBuffer;
}
/** Without bytes the file could not be read. Without an id the decoder itself cannot work. */
export type Woff2Reply = { id: number; bytes: ArrayBuffer | null } | { id: null };

const scope = self as unknown as {
  onmessage: (event: MessageEvent<Woff2Message>) => void;
  onunhandledrejection: (event: PromiseRejectionEvent) => void;
  postMessage(message: Woff2Reply, transfer?: Transferable[]): void;
};

scope.onmessage = async ({ data: { id, bytes } }) => {
  try {
    const out = await decompress(bytes);
    // A copy, because the original can lie in the memory of the decoder.
    const own = new Uint8Array(out).buffer;
    scope.postMessage({ id, bytes: own }, [own]);
  } catch {
    scope.postMessage({ id, bytes: null });
  }
};

// The decoder waits for ever when its WebAssembly cannot be compiled. This is the only sign of it,
// and the page would not hear it by itself.
scope.onunhandledrejection = () => scope.postMessage({ id: null });
