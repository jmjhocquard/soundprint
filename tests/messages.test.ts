import { expect, it } from 'vitest';
import { importMessage, slugOf, titleFromFile } from '../src/studio/messages.ts';

it('makes a title from a file name', () => {
  expect(titleFromFile('night_bus  final.wav')).toBe('night bus final');
  expect(titleFromFile('.wav')).toBe('.wav');
  expect(titleFromFile(`${'x'.repeat(90)}.mp3`)).toHaveLength(80);
  expect(titleFromFile(`${'😀'.repeat(60)}.mp3`)).toBe('😀'.repeat(40));
});

it('makes safe names for files', () => {
  expect(slugOf('Ballast')).toBe('ballast');
  expect(slugOf('Été / ../ nuit!')).toBe('ete-nuit');
  expect(slugOf('Crème Ångström')).toBe('creme-angstrom');
  for (const title of ['夜のバス', 'हिन्दी', 'йод', '한국어']) expect(slugOf(title)).toBe(title);
  expect(slugOf('???')).toBe('');
});

it('states the real limits', () => {
  expect(importMessage('file-too-large', 212 * 1024 * 1024)).toBe(
    'That file is 212 MB. The limit is 120 MB.',
  );
  expect(importMessage('too-long', 0)).toContain('10 minutes');
});
