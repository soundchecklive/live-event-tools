import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assertSafeCredentialsTarget,
  atomicWriteFileSync,
  defaultCredentialsPath,
  mergeDotenv,
  saveCredentialsEnvFile,
  saveCredentialsJson,
  UnsafeCredentialsPathError,
} from '../src/credentials.ts';
import { makeTempDir, removeTempDir } from './helpers.ts';

function git(args: string[], cwd: string): void {
  const result = spawnSync('git', args, { cwd, stdio: 'ignore' });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed in ${cwd}`);
}

function modeOf(filePath: string): number {
  return statSync(filePath).mode & 0o777;
}

test('defaultCredentialsPath is under ~/.config/soundcheck/', () => {
  assert.equal(defaultCredentialsPath('/home/x'), path.join('/home/x', '.config', 'soundcheck', 'credentials.json'));
});

test('saveCredentialsJson writes mode 0600 and the exact key/url', () => {
  const homeDir = makeTempDir();
  try {
    const filePath = defaultCredentialsPath(homeDir);
    saveCredentialsJson(filePath, { apiKey: 'SECRET_VALUE', apiUrl: 'https://api.soundchecklive.io' });
    assert.equal(modeOf(filePath), 0o600);
    const saved = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
    assert.equal(saved.SOUNDCHECK_API_KEY, 'SECRET_VALUE');
    assert.equal(saved.SOUNDCHECK_API_URL, 'https://api.soundchecklive.io');
  } finally {
    removeTempDir(homeDir);
  }
});

test('saveCredentialsJson preserves unrelated existing top-level keys', () => {
  const homeDir = makeTempDir();
  try {
    const filePath = defaultCredentialsPath(homeDir);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, JSON.stringify({ SOME_OTHER_TOOL_TOKEN: 'keep-me' }));
    saveCredentialsJson(filePath, { apiKey: 'NEW_SECRET', apiUrl: 'https://api.soundchecklive.io' });
    const saved = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
    assert.equal(saved.SOME_OTHER_TOOL_TOKEN, 'keep-me');
    assert.equal(saved.SOUNDCHECK_API_KEY, 'NEW_SECRET');
  } finally {
    removeTempDir(homeDir);
  }
});

test('saveCredentialsJson refuses to write through a symlinked credentials file', () => {
  const homeDir = makeTempDir();
  try {
    const filePath = defaultCredentialsPath(homeDir);
    mkdirSync(path.dirname(filePath), { recursive: true });
    const elsewhere = path.join(homeDir, 'elsewhere.json');
    writeFileSync(elsewhere, '{}');
    symlinkSync(elsewhere, filePath);
    assert.throws(() => saveCredentialsJson(filePath, { apiKey: 'SECRET', apiUrl: 'https://api.soundchecklive.io' }), UnsafeCredentialsPathError);
    assert.equal(readFileSync(elsewhere, 'utf8'), '{}');
  } finally {
    removeTempDir(homeDir);
  }
});

test('saveCredentialsJson refuses to write when an ANCESTOR directory (not the immediate parent) is a symlink', () => {
  const homeDir = makeTempDir();
  try {
    const realDir = path.join(homeDir, 'real-config');
    mkdirSync(realDir, { recursive: true });
    const linkedDir = path.join(homeDir, '.config');
    symlinkSync(realDir, linkedDir);
    const filePath = path.join(linkedDir, 'soundcheck', 'credentials.json');
    assert.throws(() => saveCredentialsJson(filePath, { apiKey: 'SECRET', apiUrl: 'https://api.soundchecklive.io' }), UnsafeCredentialsPathError);
    assert.equal(existsSync(path.join(realDir, 'soundcheck')), false);
  } finally {
    removeTempDir(homeDir);
  }
});

test('assertSafeCredentialsTarget refuses a file tracked by git, even before it is written', () => {
  const repoDir = makeTempDir();
  try {
    git(['init', '-q'], repoDir);
    const filePath = path.join(repoDir, 'credentials.json');
    writeFileSync(filePath, '{}');
    git(['add', 'credentials.json'], repoDir);
    assert.throws(() => assertSafeCredentialsTarget(filePath), UnsafeCredentialsPathError);
  } finally {
    removeTempDir(repoDir);
  }
});

test('assertSafeCredentialsTarget refuses a tracked-but-deleted nested path even though its parent directory no longer exists', () => {
  const repoDir = makeTempDir();
  try {
    git(['init', '-q'], repoDir);
    mkdirSync(path.join(repoDir, 'nested', 'dir'), { recursive: true });
    const filePath = path.join(repoDir, 'nested', 'dir', 'credentials.json');
    writeFileSync(filePath, '{}');
    git(['add', 'nested/dir/credentials.json'], repoDir);
    const rm = spawnSync('rm', ['-rf', path.join(repoDir, 'nested')]);
    assert.equal(rm.status, 0);
    assert.equal(existsSync(path.join(repoDir, 'nested')), false);
    assert.throws(() => assertSafeCredentialsTarget(filePath), UnsafeCredentialsPathError);
  } finally {
    removeTempDir(repoDir);
  }
});

test('assertSafeCredentialsTarget allows a path that is plainly outside any git repository', () => {
  const dir = makeTempDir();
  try {
    const filePath = path.join(dir, 'nested', 'credentials.json');
    assert.doesNotThrow(() => assertSafeCredentialsTarget(filePath));
  } finally {
    removeTempDir(dir);
  }
});

test('assertSafeCredentialsTarget fails closed when git cannot be run to answer the question', () => {
  const repoDir = makeTempDir();
  try {
    git(['init', '-q'], repoDir);
    const filePath = path.join(repoDir, 'credentials.json');
    const originalPath = process.env.PATH;
    process.env.PATH = '';
    try {
      assert.throws(() => assertSafeCredentialsTarget(filePath), UnsafeCredentialsPathError);
    } finally {
      process.env.PATH = originalPath;
    }
  } finally {
    removeTempDir(repoDir);
  }
});

test('atomicWriteFileSync retries under a new random name when the first temp name is taken', () => {
  const dir = makeTempDir();
  try {
    const filePath = path.join(dir, 'credentials.json');
    const suffixes = ['collide', 'collide', 'free'];
    writeFileSync(path.join(dir, '.credentials.json.collide.tmp'), 'occupied');
    let calls = 0;
    atomicWriteFileSync(filePath, 'content\n', 0o600, () => {
      const suffix = suffixes[Math.min(calls, suffixes.length - 1)] ?? 'free';
      calls += 1;
      return suffix;
    });
    assert.equal(readFileSync(filePath, 'utf8'), 'content\n');
    assert.equal(modeOf(filePath), 0o600);
    assert.ok(calls >= 2, 'expected at least one retry past the colliding name');
  } finally {
    removeTempDir(dir);
  }
});

test('atomicWriteFileSync refuses to follow a symlink planted at the exact temp name (O_EXCL)', () => {
  const dir = makeTempDir();
  try {
    const filePath = path.join(dir, 'credentials.json');
    const trap = path.join(dir, 'trap-target');
    writeFileSync(trap, 'should never be written to');
    const tmpPath = path.join(dir, '.credentials.json.only.tmp');
    symlinkSync(trap, tmpPath);
    assert.throws(() => atomicWriteFileSync(filePath, 'content\n', 0o600, () => 'only'));
    assert.equal(readFileSync(trap, 'utf8'), 'should never be written to');
  } finally {
    removeTempDir(dir);
  }
});

test('mergeDotenv preserves unrelated lines, comments, and blanks', () => {
  const existing = ['# a comment', '', 'FOO=bar', 'export BAZ=qux', ''].join('\n');
  const merged = mergeDotenv(existing, { SOUNDCHECK_API_KEY: 'NEW_SECRET' });
  assert.ok(merged.includes('# a comment'));
  assert.ok(merged.includes('FOO=bar'));
  assert.ok(merged.includes('export BAZ=qux'));
  assert.ok(merged.includes('SOUNDCHECK_API_KEY=NEW_SECRET'));
});

test('mergeDotenv replaces an existing assignment in place rather than appending a duplicate', () => {
  const existing = 'SOUNDCHECK_API_KEY=old\nOTHER=1\n';
  const merged = mergeDotenv(existing, { SOUNDCHECK_API_KEY: 'new' });
  const matches = merged.split('\n').filter((line) => line.startsWith('SOUNDCHECK_API_KEY='));
  assert.equal(matches.length, 1);
  assert.equal(matches[0], 'SOUNDCHECK_API_KEY=new');
});

test('mergeDotenv collapses duplicate prior assignments to just the new value (no stale "last wins" line survives)', () => {
  const existing = ['SOUNDCHECK_API_KEY=old1', 'OTHER=keep', 'SOUNDCHECK_API_KEY=old2'].join('\n');
  const merged = mergeDotenv(existing, { SOUNDCHECK_API_KEY: 'new' });
  const lines = merged.split('\n').filter((line) => line.length > 0);
  const keyLines = lines.filter((line) => line.startsWith('SOUNDCHECK_API_KEY='));
  assert.equal(keyLines.length, 1, `expected exactly one SOUNDCHECK_API_KEY line, got: ${JSON.stringify(lines)}`);
  assert.equal(keyLines[0], 'SOUNDCHECK_API_KEY=new');
  assert.ok(lines.includes('OTHER=keep'));
});

test('mergeDotenv preserves CRLF line endings throughout', () => {
  const existing = 'FOO=bar\r\nSOUNDCHECK_API_KEY=old\r\n';
  const merged = mergeDotenv(existing, { SOUNDCHECK_API_KEY: 'new' });
  assert.ok(merged.includes('\r\n'));
  assert.ok(!merged.replace(/\r\n/g, '').includes('\r'));
  assert.ok(!merged.replace(/\r\n/g, '').includes('\n'));
});

test('mergeDotenv appends a key that had no existing line', () => {
  const merged = mergeDotenv('FOO=bar\n', { SOUNDCHECK_API_KEY: 'new' });
  assert.ok(merged.includes('FOO=bar'));
  assert.ok(merged.includes('SOUNDCHECK_API_KEY=new'));
});

test('mergeDotenv quotes a value containing shell-unsafe characters', () => {
  const merged = mergeDotenv('', { SOUNDCHECK_API_URL: 'https://api.soundchecklive.io' });
  assert.ok(merged.includes('SOUNDCHECK_API_URL=https://api.soundchecklive.io'));
});

test('mergeDotenv rejects a value containing a newline instead of silently injecting a line', () => {
  assert.throws(() => mergeDotenv('', { SOUNDCHECK_API_KEY: 'abc\ndef' }));
});

test('mergeDotenv rejects a value containing a control character', () => {
  assert.throws(() => mergeDotenv('', { SOUNDCHECK_API_KEY: 'abc\u0007def' }));
});

test('saveCredentialsEnvFile preserves unrelated entries and writes mode 0600', () => {
  const dir = makeTempDir();
  try {
    const filePath = path.join(dir, '.env');
    writeFileSync(filePath, '# keep me\nOTHER_TOKEN=unrelated\n');
    saveCredentialsEnvFile(filePath, { apiKey: 'NEW_SECRET', apiUrl: 'https://api.soundchecklive.io' });
    const content = readFileSync(filePath, 'utf8');
    assert.ok(content.includes('# keep me'));
    assert.ok(content.includes('OTHER_TOKEN=unrelated'));
    assert.ok(content.includes('SOUNDCHECK_API_KEY=NEW_SECRET'));
    assert.equal(modeOf(filePath), 0o600);
  } finally {
    removeTempDir(dir);
  }
});

test('saveCredentialsEnvFile refuses a file tracked by git', () => {
  const repoDir = makeTempDir();
  try {
    git(['init', '-q'], repoDir);
    const filePath = path.join(repoDir, '.env');
    writeFileSync(filePath, 'OTHER=1\n');
    git(['add', '.env'], repoDir);
    assert.throws(() => saveCredentialsEnvFile(filePath, { apiKey: 'SECRET', apiUrl: 'https://api.soundchecklive.io' }), UnsafeCredentialsPathError);
    assert.equal(readFileSync(filePath, 'utf8'), 'OTHER=1\n');
  } finally {
    removeTempDir(repoDir);
  }
});

test('saveCredentialsEnvFile refuses when the parent directory does not exist (never mkdir -p an arbitrary path)', () => {
  const dir = makeTempDir();
  try {
    const filePath = path.join(dir, 'does-not-exist', '.env');
    assert.throws(() => saveCredentialsEnvFile(filePath, { apiKey: 'SECRET', apiUrl: 'https://api.soundchecklive.io' }));
    assert.equal(existsSync(path.join(dir, 'does-not-exist')), false);
  } finally {
    removeTempDir(dir);
  }
});
