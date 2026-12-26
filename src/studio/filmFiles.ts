import type { Range } from '../art/passage.ts';
import type { Doc } from '../doc/types.ts';
import { motionOf, stillAt } from '../editor/motion.ts';
import { drawScene } from '../output/canvas.ts';
import {
  FILM_RATE,
  type FilmKind,
  type FilmPlan,
  filmSize,
  makeFilm,
  wayFor,
} from '../output/film.ts';
import { toPng } from '../output/png.ts';
import { numbered, zip } from '../output/zip.ts';
import { stemOf } from './files.ts';
import type { Progress } from './seriesFiles.ts';
import { NotReadyError, type Session, type Sound } from './session.ts';

export const RATES = [24, 25, 30, 50, 60] as const;
/** Pixels of the shorter side. */
export const FILM_SIZES = [720, 1080, 1440, 2160] as const;
/** Lengths of a film that does not go by the sound, in seconds. */
export const FILM_LENGTHS = [4, 6, 10, 15, 30, 60] as const;
/** More pictures than this are no longer a folder that anyone wants to unpack. */
export const MOST_PICTURES = 1800;

export interface FilmChoice {
  kind: FilmKind | 'png';
  shorter: number;
  fps: number;
  /** Null for a film as long as the passage. */
  seconds: number | null;
  sound: boolean;
}

/** Seconds of the passage that a document is drawn from. */
export const passageOf = ({ range }: Pick<Doc, 'range'>, sound: Sound | null): number =>
  (range.to - range.from) * (sound?.map.duration ?? 0);

export function planOf({ page }: Pick<Doc, 'page'>, choice: FilmChoice, passage: number): FilmPlan {
  const seconds = choice.seconds ?? passage;
  return {
    ...filmSize(page.width / page.height, choice.shorter),
    fps: choice.fps,
    frames: Math.max(1, Math.round(seconds * choice.fps)),
  };
}

/** Which moment of the passage a frame shows. */
export function timeOfFrame(doc: Doc, frame: number, frames: number): number {
  const { how, direction } = motionOf(doc);
  // A drawing that builds up has to arrive. Any other goes on where it began, so it can be looped.
  const steps = how === 'build' && direction !== 'both' ? frames - 1 : frames;
  return steps > 0 ? frame / steps : 1;
}

/** The passage as it sounds, in stereo, without a click where it was cut. */
async function heardIn({ url, file }: Sound, range: Range, seconds: number): Promise<AudioBuffer> {
  const source = file ?? (url ? await (await fetch(url)).blob() : null);
  if (!source) throw new NotReadyError('The sound is not here. Open its file again.');
  const bytes = await source.arrayBuffer();
  const length = Math.max(1, Math.round(seconds * FILM_RATE));
  const context = new OfflineAudioContext(2, length, FILM_RATE);
  let whole: AudioBuffer;
  try {
    whole = await context.decodeAudioData(bytes);
  } catch {
    throw new NotReadyError(
      'This browser can measure this sound but not play it. Save the film without sound.',
    );
  }
  const node = new AudioBufferSourceNode(context, { buffer: whole });
  const edge = Math.min(0.01, seconds / 4);
  const level = new GainNode(context);
  if (range.from > 0) level.gain.setValueAtTime(0, 0).linearRampToValueAtTime(1, edge);
  if (range.to < 1) {
    level.gain.setValueAtTime(1, seconds - edge).linearRampToValueAtTime(0, seconds);
  }
  node.connect(level).connect(context.destination);
  node.start(0, range.from * whole.duration);
  return context.startRendering();
}

/** The document in motion, as a film or as one picture for each frame. */
export async function filmOf(
  session: Session,
  doc: Doc,
  choice: FilmChoice,
  { signal, onStep }: Progress,
  when = new Date(),
): Promise<Blob> {
  const { get } = session.pictures;
  const sound = session.sound(doc.sound?.id);
  const passage = passageOf(doc, sound);
  const plan = planOf(doc, choice, passage);
  const { width, height, frames } = plan;
  // What could not be had before may be there now.
  session.retry();
  const sceneAt = async (frame: number) => {
    onStep(frame, frames);
    const now = stillAt(doc, timeOfFrame(doc, frame, frames), frames / plan.fps);
    return (await session.completeOf(now, signal, false)).scene;
  };

  if (choice.kind === 'png') {
    if (frames > MOST_PICTURES) {
      throw new NotReadyError(
        `That is more than ${MOST_PICTURES} pictures. Choose a shorter film.`,
      );
    }
    const files: Blob[] = [];
    for (let frame = 0; frame < frames; frame++) {
      signal.throwIfAborted();
      const scene = await sceneAt(frame);
      files.push(
        await toPng(scene, {
          ...{ longest: Math.max(width, height), ground: true, bleed: false, pictures: get },
        }),
      );
    }
    const names = numbered(
      files.map(() => 'frame'),
      'png',
    );
    return zip(
      files.map((data, i) => ({ name: names[i] as string, data })),
      when,
      signal,
    );
  }

  const way = await wayFor(choice.kind, plan);
  if (!way) {
    throw new NotReadyError(
      `This browser cannot make ${choice.kind === 'mp4' ? 'an MP4' : 'a WebM'} of this size.`,
    );
  }
  const heard =
    choice.sound && choice.seconds === null && sound && way.audio
      ? await heardIn(sound, doc.range, passage)
      : null;
  return makeFilm({
    ...{ kind: choice.kind, way, plan, signal, sound: heard },
    title: doc.details.title?.trim() || doc.name,
    draw: async (canvas, frame) => {
      const scene = await sceneAt(frame);
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('This browser did not provide a canvas to draw on.');
      context.setTransform(1, 0, 0, 1, 0, 0);
      // What a sheet without paper lies on.
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      const view = [width / scene.width, 0, 0, height / scene.height, 0, 0] as const;
      drawScene(context, scene, [...view], { ground: true, pictures: get });
    },
  });
}

export const filmName = (doc: Doc, kind: FilmChoice['kind']): string =>
  kind === 'png' ? `${stemOf(doc)}-frames.zip` : `${stemOf(doc)}.${kind}`;
