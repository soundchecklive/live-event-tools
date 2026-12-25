import test from 'node:test';
import assert from 'node:assert/strict';

import { run } from '../src/cli.ts';
import { DEFAULT_API_URL } from '../src/constants.ts';
import { CapturingWritable, makeTempDir, removeTempDir } from './helpers.ts';

function baseIo(cwd: string, stdout: CapturingWritable, stderr: CapturingWritable) {
  return {
    cwd,
    homeDir: cwd,
    isTTY: false,
    stdin: { on: () => undefined } as unknown as NodeJS.ReadableStream,
    stdout: stdout.stream,
    stderr: stderr.stream,
    fetchImpl: (async () => {
      throw new Error('network disabled in this test, with an internal detail like 10.0.0.5 that must never surface');
    }) as unknown as typeof fetch,
  };
}

test('login through the CLI makes a real start call, and a network failure is reported cleanly (no raw error text)', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['login'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 1);
    assert.ok(!stdout.text().includes('network disabled in this test'));
    assert.ok(!stdout.text().includes('10.0.0.5'));
  } finally {
    removeTempDir(cwd);
  }
});

test('login --api-url flag wins over SOUNDCHECK_API_URL for the start call', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const calls: string[] = [];
  try {
    const io = {
      ...baseIo(cwd, stdout, stderr),
      fetchImpl: (async (url: string) => {
        calls.push(url);
        return { status: 201, json: async () => ({ status: 201, data: { claim_token: 'actk_x', user_code: '123456', verification_uri: 'https://app.soundchecklive.io/agent-claim', expires_in: 1, interval: 1 } }) };
      }) as unknown as typeof fetch,
      env: { SOUNDCHECK_API_URL: 'https://env.example.com' },
    };
    await run(['login', '--api-url', 'https://flag.example.com', '--no-open'], io);
    assert.ok(calls[0]?.startsWith('https://flag.example.com/'), calls[0]);
  } finally {
    removeTempDir(cwd);
  }
});

test('login falls back to SOUNDCHECK_API_URL when no --api-url flag is given', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const calls: string[] = [];
  try {
    const io = {
      ...baseIo(cwd, stdout, stderr),
      fetchImpl: (async (url: string) => {
        calls.push(url);
        throw new Error('stop after start');
      }) as unknown as typeof fetch,
      env: { SOUNDCHECK_API_URL: 'https://env.example.com' },
    };
    await run(['login'], io);
    assert.ok(calls[0]?.startsWith('https://env.example.com/'), calls[0]);
  } finally {
    removeTempDir(cwd);
  }
});

test('login uses the published default API host with neither --api-url nor SOUNDCHECK_API_URL', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const calls: string[] = [];
  try {
    const io = {
      ...baseIo(cwd, stdout, stderr),
      fetchImpl: (async (url: string) => {
        calls.push(url);
        throw new Error('stop after start');
      }) as unknown as typeof fetch,
    };
    await run(['login'], io);
    assert.ok(calls[0]?.startsWith(DEFAULT_API_URL), calls[0]);
  } finally {
    removeTempDir(cwd);
  }
});

test('login rejects an unsafe --api-url (e.g. javascript:) before ever touching the network', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  let called = false;
  try {
    const io = {
      ...baseIo(cwd, stdout, stderr),
      fetchImpl: (async () => {
        called = true;
        throw new Error('should never be called');
      }) as unknown as typeof fetch,
    };
    const code = await run(['login', '--api-url', 'javascript:alert(1)'], io);
    assert.equal(code, 1);
    assert.equal(called, false);
  } finally {
    removeTempDir(cwd);
  }
});

test('directory cities --api-url flag wins over SOUNDCHECK_API_URL and the default', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const calls: string[] = [];
  try {
    const io = {
      ...baseIo(cwd, stdout, stderr),
      fetchImpl: (async (url: string) => {
        calls.push(url);
        return { status: 200, json: async () => ({ status: 200, data: { cities: [] } }) };
      }) as unknown as typeof fetch,
      env: { SOUNDCHECK_API_URL: 'https://env.example.com' },
    };
    await run(['directory', 'cities', '--api-url', 'https://flag.example.com'], io);
    assert.ok(calls[0]?.startsWith('https://flag.example.com'), calls[0]);
  } finally {
    removeTempDir(cwd);
  }
});

test('directory cities falls back to SOUNDCHECK_API_URL when no --api-url flag is given', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const calls: string[] = [];
  try {
    const io = {
      ...baseIo(cwd, stdout, stderr),
      fetchImpl: (async (url: string) => {
        calls.push(url);
        return { status: 200, json: async () => ({ status: 200, data: { cities: [] } }) };
      }) as unknown as typeof fetch,
      env: { SOUNDCHECK_API_URL: 'https://env.example.com' },
    };
    await run(['directory', 'cities'], io);
    assert.ok(calls[0]?.startsWith('https://env.example.com'), calls[0]);
  } finally {
    removeTempDir(cwd);
  }
});

test('directory cities uses the published default with neither --api-url nor SOUNDCHECK_API_URL', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const calls: string[] = [];
  try {
    const io = {
      ...baseIo(cwd, stdout, stderr),
      fetchImpl: (async (url: string) => {
        calls.push(url);
        return { status: 200, json: async () => ({ status: 200, data: { cities: [] } }) };
      }) as unknown as typeof fetch,
    };
    await run(['directory', 'cities'], io);
    assert.ok(calls[0]?.startsWith(DEFAULT_API_URL), calls[0]);
  } finally {
    removeTempDir(cwd);
  }
});

test('directory venues without --city fails fast through the CLI, no network call attempted', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['directory', 'venues'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 2);
    assert.ok(stdout.text().includes('--city'));
  } finally {
    removeTempDir(cwd);
  }
});

test('an unknown directory subcommand is a clean error, not a crash', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['directory', 'bogus'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 2);
    assert.ok(stderr.text().includes('unknown directory subcommand'));
  } finally {
    removeTempDir(cwd);
  }
});

test('--help lists the new directory and login commands', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['--help'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 0);
    assert.ok(stdout.text().includes('directory cities'));
    assert.ok(stdout.text().includes('login'));
  } finally {
    removeTempDir(cwd);
  }
});
