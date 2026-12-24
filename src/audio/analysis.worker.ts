import { DEMO_RATE, type DemoId, renderDemo } from './demos.ts';
import { Extractor, extract } from './extract.ts';
import type { SoundMap } from './soundmap.ts';
import { encodeWav } from './wav.ts';

export type AnalysisRequest =
  | { type: 'start'; frames: number; channels: number; rate: number }
  | { type: 'chunk'; data: Float32Array[] }
  | { type: 'finish' }
  | { type: 'demo'; id: DemoId };

export type AnalysisReply = { type: 'next' } | { type: 'done'; map: SoundMap; wav?: ArrayBuffer };

const scope = self as unknown as {
  onmessage: (event: MessageEvent<AnalysisRequest>) => void;
  postMessage(message: AnalysisReply, transfer?: Transferable[]): void;
};

let extractor: Extractor | null = null;

scope.onmessage = ({ data }) => {
  switch (data.type) {
    case 'start':
      extractor = new Extractor(data.frames, data.channels, data.rate);
      scope.postMessage({ type: 'next' });
      return;
    case 'chunk':
      extractor?.push(data.data);
      scope.postMessage({ type: 'next' });
      return;
    case 'finish':
      if (extractor) scope.postMessage({ type: 'done', map: extractor.finish() });
      extractor = null;
      return;
    case 'demo': {
      const pcm = renderDemo(data.id);
      const map = extract(pcm, DEMO_RATE);
      const wav = encodeWav(pcm, DEMO_RATE);
      scope.postMessage({ type: 'done', map, wav }, [wav]);
    }
  }
};
