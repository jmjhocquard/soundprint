import { expect, it } from 'vitest';
import { exportFileName, importMessage, titleFromFile } from '../src/studio/messages.ts';

it('makes a title from a file name', () => {
  expect(titleFromFile('night_bus  final.wav')).toBe('night bus final');
  expect(titleFromFile('.wav')).toBe('.wav');
  expect(titleFromFile(`${'x'.repeat(90)}.mp3`)).toHaveLength(80);
  expect(titleFromFile(`${'😀'.repeat(60)}.mp3`)).toBe('😀'.repeat(40));
});

it('makes safe export names', () => {
  expect(exportFileName('Ballast', 'knot', 'svg')).toBe('ballast-knot.svg');
  expect(exportFileName('Été / ../ nuit!', 'veil', 'png')).toBe('ete-nuit-veil.png');
  expect(exportFileName('Crème Ångström', 'veil', 'pdf')).toBe('creme-angstrom-veil.pdf');
  for (const title of ['夜のバス', 'हिन्दी', 'йод', '한국어']) {
    expect(exportFileName(title, 'knot', 'png')).toBe(`${title}-knot.png`);
  }
  expect(exportFileName('???', 'knot', 'png')).toBe('soundprint-knot.png');
});

it('states the real limits', () => {
  expect(importMessage('file-too-large', 212 * 1024 * 1024)).toBe(
    'That file is 212 MB. The limit is 120 MB.',
  );
  expect(importMessage('too-long', 0)).toContain('10 minutes');
});
