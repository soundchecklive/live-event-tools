import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { run } from '../src/cli.ts';
import {
  clearStoredCredentials,
  defaultCredentialsPath,
  loadCredentials,
  saveCredentialsJson,
  UnsafeCredentialsPathError,
} from '../src/credentials.ts';
import { CapturingWritable, makeTempDir, removeTempDir } from './helpers.ts';

function baseIo(homeDir: string, stdout: CapturingWritable, stderr: CapturingWritable, env?: NodeJS.ProcessEnv) {
  return {
    cwd: homeDir,
    homeDir,
    isTTY: false,
    stdin: { on: () => undefined } as unknown as NodeJS.ReadableStream,
    stdout: stdout.stream,
    stderr: stderr.stream,
    fetchImpl: (async () => {
      throw new Error('unexpected network call');
    }) as unknown as typeof fetch,
    ...(env !== undefined ? { env } : {}),
  };
}

test('loadCredentials returns source none when neither env nor file is present', () => {
  const home = makeTempDir();
  try {
    const loaded = loadCredentials({ homeDir: home, env: {} });
    assert.equal(loaded.source, 'none');
    assert.equal(loaded.apiKey, undefined);
    assert.equal(loaded.apiUrl, undefined);
    assert.equal(loaded.credentialsPath, defaultCredentialsPath(home));
  } finally {
    removeTempDir(home);
  }
});

test('loadCredentials reads saved JSON file when env var is absent', () => {
  const home = makeTempDir();
  try {
    const credPath = defaultCredentialsPath(home);
    saveCredentialsJson(credPath, {
      apiKey: 'ak_from_file_secret',
      apiUrl: 'https://dev.api.soundchecklive.io',
    });
    const loaded = loadCredentials({ homeDir: home, env: {} });
    assert.equal(loaded.source, 'file');
    assert.equal(loaded.apiKey, 'ak_from_file_secret');
    assert.equal(loaded.apiUrl, 'https://dev.api.soundchecklive.io');
  } finally {
    removeTempDir(home);
  }
});

test('loadCredentials prefers SOUNDCHECK_API_KEY env var over stored file key', () => {
  const home = makeTempDir();
  try {
    const credPath = defaultCredentialsPath(home);
    saveCredentialsJson(credPath, {
      apiKey: 'ak_file_key',
      apiUrl: 'https://dev.api.soundchecklive.io',
    });
    const loaded = loadCredentials({
      homeDir: home,
      env: { SOUNDCHECK_API_KEY: '  ak_env_key  ' },
    });
    assert.equal(loaded.source, 'env');
    assert.equal(loaded.apiKey, 'ak_env_key');
    assert.equal(loaded.apiUrl, 'https://dev.api.soundchecklive.io');
  } finally {
    removeTempDir(home);
  }
});

test('loadCredentials refuses symlink credentials file', () => {
  const home = makeTempDir();
  const external = makeTempDir();
  try {
    const target = path.join(external, 'secret.json');
    writeFileSync(target, JSON.stringify({ SOUNDCHECK_API_KEY: 'ak_symlink_secret' }));
    const credPath = defaultCredentialsPath(home);
    mkdirSync(path.dirname(credPath), { recursive: true });
    symlinkSync(target, credPath);
    assert.throws(() => loadCredentials({ homeDir: home, env: {} }), UnsafeCredentialsPathError);
  } finally {
    removeTempDir(home);
    removeTempDir(external);
  }
});

test('clearStoredCredentials removes auth keys, preserves unrelated keys, and deletes empty file', () => {
  const home = makeTempDir();
  try {
    const credPath = defaultCredentialsPath(home);
    mkdirSync(path.dirname(credPath), { recursive: true });
    writeFileSync(
      credPath,
      JSON.stringify({
        SOUNDCHECK_API_KEY: 'ak_secret',
        SOUNDCHECK_API_URL: 'https://api.soundchecklive.io',
        OTHER_SETTING: 'keep-me',
      })
    );
    const first = clearStoredCredentials(credPath);
    assert.equal(first.removed, true);
    assert.equal(existsSync(credPath), true);
    const parsed = JSON.parse(readFileSync(credPath, 'utf8')) as Record<string, unknown>;
    assert.deepEqual(parsed, { OTHER_SETTING: 'keep-me' });

    const second = clearStoredCredentials(credPath);
    assert.equal(second.removed, false);

    saveCredentialsJson(credPath, {
      apiKey: 'ak_only',
      apiUrl: 'https://api.soundchecklive.io',
    });
    writeFileSync(
      credPath,
      JSON.stringify({
        SOUNDCHECK_API_KEY: 'ak_only',
        SOUNDCHECK_API_URL: 'https://api.soundchecklive.io',
      })
    );
    const third = clearStoredCredentials(credPath);
    assert.equal(third.removed, true);
    assert.equal(existsSync(credPath), false);
  } finally {
    removeTempDir(home);
  }
});

test('clearStoredCredentials refuses git-tracked credentials file', () => {
  const repo = makeTempDir();
  try {
    spawnSync('git', ['init'], { cwd: repo });
    const tracked = path.join(repo, 'credentials.json');
    writeFileSync(tracked, JSON.stringify({ SOUNDCHECK_API_KEY: 'ak_tracked' }));
    spawnSync('git', ['add', 'credentials.json'], { cwd: repo });
    assert.throws(() => clearStoredCredentials(tracked), UnsafeCredentialsPathError);
  } finally {
    removeTempDir(repo);
  }
});

test('auth status reports metadata in JSON without ever printing the API key', async () => {
  const home = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const secret = 'ak_super_secret_value_never_print';
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: secret,
      apiUrl: 'https://dev.api.soundchecklive.io',
    });
    const code = await run(['auth', 'status', '--agent', 'json'], baseIo(home, stdout, stderr, {}));
    assert.equal(code, 0);
    assert.ok(!stdout.text().includes(secret));
    assert.ok(!stderr.text().includes(secret));
    const parsed = JSON.parse(stdout.text()) as Record<string, unknown>;
    assert.equal(parsed.command, 'auth status');
    assert.equal(parsed.authenticated, true);
    assert.equal(parsed.source, 'file');
    assert.equal(parsed.apiUrl, 'https://dev.api.soundchecklive.io');
    assert.equal(parsed.mcpUrl, 'https://dev.api.soundchecklive.io/mcp');
    assert.equal(parsed.publicMcpUrl, 'https://dev.api.soundchecklive.io/public/mcp');
  } finally {
    removeTempDir(home);
  }
});

test('logout clears stored credentials and warns if SOUNDCHECK_API_KEY env is still set', async () => {
  const home = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const secret = 'ak_env_secret_logout';
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: 'ak_file_secret_logout',
      apiUrl: 'https://api.soundchecklive.io',
    });
    const code = await run(
      ['logout', '--agent', 'json'],
      baseIo(home, stdout, stderr, { SOUNDCHECK_API_KEY: secret })
    );
    assert.equal(code, 0);
    assert.equal(existsSync(defaultCredentialsPath(home)), false);
    assert.ok(!stdout.text().includes(secret));
    assert.ok(!stdout.text().includes('ak_file_secret_logout'));
    const parsed = JSON.parse(stdout.text()) as Record<string, unknown>;
    assert.equal(parsed.removed, true);
    assert.equal(parsed.envStillSet, true);
  } finally {
    removeTempDir(home);
  }
});
