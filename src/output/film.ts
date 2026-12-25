import type { AudioCodec, VideoCodec } from 'mediabunny';

/**
 * Films, made by the encoders of the browser and put together by Mediabunny.
 * Frames are drawn one by one and given exact times, so a slow computer takes
 * longer but makes the same film.
 */
export type FilmKind = 'mp4' | 'webm';

export interface FilmPlan {
  width: number;
  height: number;
  fps: number;
  frames: number;
}

/** What a film is packed with. */
export interface Way {
  video: VideoCodec;
  /** Null for a film without sound, and where the browser can pack none. */
  audio: AudioCodec | null;
}

/** In MP4 only what every player opens. */
const PICTURE: Record<FilmKind, readonly VideoCodec[]> = {
  mp4: ['avc'],
  webm: ['vp9', 'av1', 'vp8'],
};
/** Not every browser packs AAC. Opus in an MP4 opens in browsers and in most players. */
const SOUND: Record<FilmKind, readonly AudioCodec[]> = {
  mp4: ['aac', 'opus'],
  webm: ['opus'],
};

export const FILM_RATE = 48_000;

/** Bits a second for drawings with hard edges, which show the marks of thrift first. */
const bitrateOf = ({ width, height, fps }: FilmPlan): number =>
  Math.round(Math.min(60e6, Math.max(2e6, width * height * fps * 0.18)));
const SOUND_BITRATE = 192_000;

/** Sides have to be even numbers for the encoders. */
export function filmSize(ratio: number, shorter: number): { width: number; height: number } {
  const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
  return ratio >= 1
    ? { width: even(shorter * ratio), height: even(shorter) }
    : { width: even(shorter), height: even(shorter / ratio) };
}

/** How this browser can make such a film, or null where it cannot. */
export async function wayFor(kind: FilmKind, plan: FilmPlan): Promise<Way | null> {
  if (!('VideoEncoder' in globalThis)) return null;
  const { getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Quality } = await import(
    './muxer.ts'
  );
  const { width, height, fps } = plan;
  const video = await getFirstEncodableVideoCodec([...PICTURE[kind]], {
    ...{ width, height, frameRate: fps },
    quality: new Quality({ bitrate: bitrateOf(plan) }),
  });
  if (!video) return null;
  const audio =
    'AudioEncoder' in globalThis
      ? await getFirstEncodableAudioCodec([...SOUND[kind]], {
          ...{ numberOfChannels: 2, sampleRate: FILM_RATE },
          quality: new Quality({ bitrate: SOUND_BITRATE }),
        })
      : null;
  return { video, audio };
}

interface Film {
  kind: FilmKind;
  way: Way;
  plan: FilmPlan;
  title: string;
  /** As long as the film. */
  sound: AudioBuffer | null;
  signal: AbortSignal;
  /** Draws one frame onto the canvas, all of it. */
  draw(canvas: OffscreenCanvas, frame: number): Promise<void>;
}

/** One second of a sound, or what is left of it. */
function secondOf(sound: AudioBuffer, second: number): AudioBuffer | null {
  const { numberOfChannels, sampleRate } = sound;
  const from = second * sampleRate;
  const length = Math.min(sampleRate, sound.length - from);
  if (length <= 0) return null;
  const part = new AudioBuffer({ numberOfChannels, length, sampleRate });
  for (let channel = 0; channel < numberOfChannels; channel++) {
    part.copyToChannel(sound.getChannelData(channel).subarray(from, from + length), channel);
  }
  return part;
}

export async function makeFilm(film: Film): Promise<Blob> {
  const { kind, way, plan, title, sound, signal, draw } = film;
  const { width, height, fps, frames } = plan;
  const media = await import('./muxer.ts');
  const canvas = new OffscreenCanvas(width, height);
  const target = new media.BufferTarget();
  const output = new media.Output({
    format: kind === 'mp4' ? new media.Mp4OutputFormat() : new media.WebMOutputFormat(),
    target,
  });
  const pictures = new media.CanvasSource(canvas, {
    codec: way.video,
    quality: new media.Quality({ bitrate: bitrateOf(plan) }),
  });
  output.addVideoTrack(pictures, { frameRate: fps });
  const heard =
    sound && way.audio
      ? new media.AudioBufferSource({
          codec: way.audio,
          quality: new media.Quality({ bitrate: SOUND_BITRATE }),
        })
      : null;
  if (heard) output.addAudioTrack(heard);
  if (title) output.setMetadataTags({ title });
  try {
    await output.start();
    for (let frame = 0; frame < frames; frame++) {
      signal.throwIfAborted();
      // Sound and pictures of the same second lie beside each other in the file.
      if (heard && sound && frame % fps === 0) {
        const part = secondOf(sound, frame / fps);
        if (part) await heard.add(part);
      }
      await draw(canvas, frame);
      signal.throwIfAborted();
      await pictures.add(frame / fps, 1 / fps);
    }
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    // Gives the pixel memory back now.
    canvas.width = 0;
  }
  if (!target.buffer) throw new Error('The film came out empty.');
  return new Blob([target.buffer], { type: `video/${kind}` });
}
