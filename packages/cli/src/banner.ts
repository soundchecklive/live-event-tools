import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LETTER_S = [
  [1, 1, 1, 1, 1],
  [1, 0, 0, 0, 0],
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 1],
  [1, 1, 1, 1, 1],
];
const LETTER_C = [
  [1, 1, 1, 1, 1],
  [1, 0, 0, 0, 0],
  [1, 0, 0, 0, 0],
  [1, 0, 0, 0, 0],
  [1, 1, 1, 1, 1],
];

function renderLetterRow(letter: number[][], row: number): string {
  return (letter[row] ?? []).map((pixel) => (pixel ? '\u2588\u2588' : '  ')).join('');
}

const LOGO = LETTER_S.map((_, row) => `${renderLetterRow(LETTER_S, row)}  ${renderLetterRow(LETTER_C, row)}`);

let cachedVersion: string | null = null;

function findPackageJson(startDir: string): string | null {
  let dir = startDir;
  for (let i = 0; i < 6; i += 1) {
    const candidate = path.join(dir, 'package.json');
    if (existsSync(candidate)) {
      try {
        const pkg = JSON.parse(readFileSync(candidate, 'utf8')) as { name?: string };
        if (pkg.name === '@soundchecklive/cli') return candidate;
      } catch {}
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

export function cliVersion(): string {
  if (cachedVersion !== null) return cachedVersion;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const pkgPath = findPackageJson(here);
  if (pkgPath === null) {
    cachedVersion = '0.0.0';
    return cachedVersion;
  }
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string };
  cachedVersion = pkg.version ?? '0.0.0';
  return cachedVersion;
}

export function renderBanner(): string {
  const tagline = ['Soundcheck CLI', `v${cliVersion()}`];
  const subtitle = 'Live-event ops for your terminal and coding agents';
  const lines: string[] = [];
  for (let i = 0; i < LOGO.length; i += 1) {
    const right = i === 1 ? tagline.join(' ') : i === 3 ? subtitle : '';
    lines.push(`  ${LOGO[i]}   ${right}`);
  }
  return `${lines.join('\n')}\n`;
}
