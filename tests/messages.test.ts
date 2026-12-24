import { expect, it } from 'vitest';
import { exportFileName, importMessage, titleFromFile } from '../src/ui/messages.ts';

it('makes a title from a file name', () => {
  expect(titleFromFile('night_bus  final.wav')).toBe('night bus final');
  expect(titleFromFile('.wav')).toBe('.wav');
  expect(titleFromFile(`${'x'.repeat(90)}.mp3`)).toHaveLength(60);
  expect(titleFromFile(`${'😀'.repeat(60)}.mp3`)).toBe('😀'.repeat(30));
});

it('makes safe export names', () => {
  expect(exportFileName('Ballast', 'line', 'svg')).toBe('ballast-line.svg');
  expect(exportFileName('Été / ../ nuit!', 'disc', 'png')).toBe('ete-nuit-disc.png');
  expect(exportFileName('Crème Ångström', 'disc', 'png')).toBe('creme-angstrom-disc.png');
  for (const title of ['夜のバス', 'हिन्दी', 'йод', '한국어']) {
    expect(exportFileName(title, 'bars', 'png')).toBe(`${title}-bars.png`);
  }
  expect(exportFileName('???', 'bars', 'png')).toBe('soundprint-bars.png');
});

it('states the real limits', () => {
  expect(importMessage('file-too-large', 212 * 1024 * 1024)).toBe(
    'That file is 212 MB. The limit is 120 MB.',
  );
  expect(importMessage('too-long', 0)).toContain('10 minutes');
});
