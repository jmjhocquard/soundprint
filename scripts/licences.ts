/**
 * Writes public/third-party-licenses.txt: every package that ends up in the site,
 * with its licence as it was shipped. Run `node scripts/licences.ts` after a change
 * of dependencies, and with `--check` to see whether the file is up to date.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'public/third-party-licenses.txt');

interface Manifest {
  name: string;
  version: string;
  license?: string;
  repository?: string | { url?: string };
  homepage?: string;
  dependencies?: Record<string, string>;
}

/** Libraries that a package holds in compiled form and does not name in its own licence. */
const WITHIN: Record<string, readonly { name: string; source: string; notice: string }[]> = {
  harfbuzzjs: [
    { name: 'HarfBuzz', source: 'https://github.com/harfbuzz/harfbuzz', notice: 'harfbuzz' },
  ],
  'woff2-encoder': [
    { name: 'WOFF2', source: 'https://github.com/google/woff2', notice: 'woff2' },
    { name: 'Brotli', source: 'https://github.com/google/brotli', notice: 'brotli' },
  ],
};

const manifestIn = (folder: string): Manifest =>
  JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));

/** Looks for a package the way Node does, from the folder of the one that needs it. */
function folderOf(name: string, from: string): string {
  for (let at = from; ; at = dirname(at)) {
    const folder = join(at, 'node_modules', name);
    if (existsSync(join(folder, 'package.json'))) return realpathSync(folder);
    if (at === dirname(at)) throw new Error(`${name} is not installed. Run pnpm install first.`);
  }
}

function sourceOf({ repository, homepage }: Manifest): string {
  const url = typeof repository === 'string' ? repository : repository?.url;
  if (!url) return homepage ?? '';
  const plain = url.replace(/^git\+/, '').replace(/^(git|ssh):\/\/(git@)?/, 'https://');
  return (/^[\w-]+\/[\w.-]+$/.test(plain) ? `https://github.com/${plain}` : plain)
    .replace(/^github:/, 'https://github.com/')
    .replace(/\.git$/, '');
}

function licenceIn(folder: string, { name, license = '' }: Manifest): string {
  const file = readdirSync(folder).find((entry) => /^licen[cs]e(\.(md|txt))?$/i.test(entry));
  if (file) return readFileSync(join(folder, file), 'utf8');
  // Some only have it in their readme. Those are copied out by hand.
  const copied = join(ROOT, `scripts/notices/${name}.txt`);
  if (existsSync(copied)) return readFileSync(copied, 'utf8');
  throw new Error(`${name} (${license}) comes without the text of its licence.`);
}

/** Only types, which no visitor ever receives. */
const isTypes = (name: string): boolean => name.startsWith('@types/');

export function thirdParty(): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const add = (names: Iterable<string>, from: string) => {
    for (const name of names) {
      if (isTypes(name)) continue;
      const folder = folderOf(name, from);
      if (seen.has(folder)) continue;
      seen.add(folder);
      const manifest = manifestIn(folder);
      const head = [
        `=== ${manifest.name} ${manifest.version} ===`,
        `Licence: ${manifest.license ?? 'see below'}`,
        `Source: ${sourceOf(manifest)}`,
      ];
      parts.push(`${head.join('\n')}\n\n${licenceIn(folder, manifest).trim()}\n`);
      for (const { name: inner, source, notice } of WITHIN[name] ?? []) {
        const text = readFileSync(join(ROOT, `scripts/notices/${notice}.txt`), 'utf8');
        parts.push(`=== ${inner}, inside ${name} ===\nSource: ${source}\n\n${text.trim()}\n`);
      }
      add(Object.keys(manifest.dependencies ?? {}), folder);
    }
  };
  add(Object.keys(manifestIn(ROOT).dependencies ?? {}), ROOT);
  const top = [
    'Soundprint is published under the MIT licence. It ships code from the projects below, each',
    'under its own licence. None of it was changed.',
    '',
    'The fonts have licences of their own. Each one lies beside its files, in fonts/<name>/LICENSE.txt.',
  ];
  const text = `${top.join('\n')}\n\n${parts.join('\n')}`;
  return text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '');
}

if (process.argv[1] === import.meta.filename) {
  const text = thirdParty();
  if (!process.argv.includes('--check')) writeFileSync(OUT, text);
  else if (readFileSync(OUT, 'utf8') !== text) {
    console.error('public/third-party-licenses.txt is out of date. Run node scripts/licences.ts.');
    process.exitCode = 1;
  }
}
