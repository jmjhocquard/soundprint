import { type ArtRequest, generate } from '../art/generate.ts';
import { buffersOf, type Layer } from '../art/geometry.ts';
import type { SoundMap } from '../audio/soundmap.ts';

export type DrawingMessage =
  | { type: 'sound'; sound: string; map: SoundMap }
  | { type: 'forget'; sound: string }
  | { type: 'draw'; sound: string; request: ArtRequest };

export type DrawingReply = { ok: true; layers: Layer[] } | { ok: false; reason: string };

const scope = self as unknown as {
  onmessage: (event: MessageEvent<DrawingMessage>) => void;
  postMessage(message: DrawingReply, transfer?: Transferable[]): void;
};
const sounds = new Map<string, SoundMap>();

scope.onmessage = ({ data }) => {
  if (data.type === 'sound') sounds.set(data.sound, data.map);
  else if (data.type === 'forget') sounds.delete(data.sound);
  else {
    try {
      const map = sounds.get(data.sound);
      if (!map) throw new Error('That sound is not loaded.');
      const layers = generate(map, data.request);
      scope.postMessage({ ok: true, layers }, buffersOf(layers));
    } catch (error) {
      scope.postMessage({ ok: false, reason: String(error) });
    }
  }
};
