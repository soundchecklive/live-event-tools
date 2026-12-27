import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { run } from '../src/cli.ts';
import { defaultCredentialsPath, saveCredentialsJson } from '../src/credentials.ts';
import { CapturingWritable, makeTempDir, removeTempDir } from './helpers.ts';

interface CapturedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string | undefined;
}

function makeResponse(status: number, body: string) {
  return {
    status,
    headers: { get: () => 'application/json' },
    text: async () => body,
  };
}

function makeIo(
  homeDir: string,
  stdout: CapturingWritable,
  stderr: CapturingWritable,
  fetchImpl: typeof fetch,
  env?: NodeJS.ProcessEnv,
  stdinText = ''
) {
  return {
    cwd: homeDir,
    homeDir,
    isTTY: false,
    stdin: Readable.from(stdinText ? [stdinText] : []),
    stdout: stdout.stream,
    stderr: stderr.stream,
    fetchImpl,
    ...(env !== undefined ? { env } : {}),
  };
}

test('api GET sends bearer token, query params, and custom headers', async () => {
  const home = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const calls: CapturedCall[] = [];
  const secret = 'ak_api_get_secret';
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: secret,
      apiUrl: 'https://api.soundchecklive.io',
    });
    const fetchMock = (async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
      calls.push({ url, method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body });
      return makeResponse(200, JSON.stringify({ data: { items: [1, 2] } }));
    }) as unknown as typeof fetch;

    const code = await run(
      ['api', 'GET', '/api/v1/events', '--query', 'limit=10', '--query', 'status=confirmed', '--header', 'X-Trace: abc', '--agent', 'json'],
      makeIo(home, stdout, stderr, fetchMock, {})
    );
    assert.equal(code, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, 'https://api.soundchecklive.io/api/v1/events?limit=10&status=confirmed');
    assert.equal(calls[0]?.method, 'GET');
    assert.equal(calls[0]?.headers.authorization, `Bearer ${secret}`);
    assert.equal(calls[0]?.headers['X-Trace'], 'abc');
    assert.ok(!stdout.text().includes(secret));
    const parsed = JSON.parse(stdout.text()) as { ok: boolean; status: number; data: { data: { items: number[] } } };
    assert.equal(parsed.ok, true);
    assert.equal(parsed.status, 200);
    assert.deepEqual(parsed.data.data.items, [1, 2]);
  } finally {
    removeTempDir(home);
  }
});

test('api POST/PATCH/DELETE support --data, --data-file, and stdin -', async () => {
  const home = makeTempDir();
  const calls: CapturedCall[] = [];
  const secret = 'ak_api_write_secret';
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: secret,
      apiUrl: 'https://api.soundchecklive.io',
    });
    const fetchMock = (async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
      calls.push({ url, method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body });
      return makeResponse(200, JSON.stringify({ ok: true }));
    }) as unknown as typeof fetch;

    const out1 = new CapturingWritable();
    const err1 = new CapturingWritable();
    const c1 = await run(['api', 'POST', '/api/v1/events', '--data', '{"name":"Gig"}', '--agent', 'json'], makeIo(home, out1, err1, fetchMock, {}));
    assert.equal(c1, 0);
    assert.equal(calls[0]?.method, 'POST');
    assert.equal(calls[0]?.headers['content-type'], 'application/json');
    assert.equal(calls[0]?.body, '{"name":"Gig"}');

    const bodyFile = path.join(home, 'patch.json');
    writeFileSync(bodyFile, '{"name":"Updated"}');
    const out2 = new CapturingWritable();
    const err2 = new CapturingWritable();
    const c2 = await run(['api', 'PATCH', '/api/v1/events/e1', '--data-file', bodyFile, '--agent', 'json'], makeIo(home, out2, err2, fetchMock, {}));
    assert.equal(c2, 0);
    assert.equal(calls[1]?.method, 'PATCH');
    assert.equal(calls[1]?.body, '{"name":"Updated"}');

    const out3 = new CapturingWritable();
    const err3 = new CapturingWritable();
    const c3 = await run(['api', 'DELETE', '/api/v1/events/e1', '--data-file', '-', '--agent', 'json'], makeIo(home, out3, err3, fetchMock, {}, '{"reason":"dup"}'));
    assert.equal(c3, 0);
    assert.equal(calls[2]?.method, 'DELETE');
    assert.equal(calls[2]?.body, '{"reason":"dup"}');
  } finally {
    removeTempDir(home);
  }
});

test('api rejects external URLs, path traversal, forbidden headers, and GET with body', async () => {
  const home = makeTempDir();
  const fetchMock = (async () => {
    throw new Error('must not reach network');
  }) as unknown as typeof fetch;
  const badArgs: string[][] = [
    ['api', 'GET', 'https://evil.example/steal', '--public', '--agent', 'json'],
    ['api', 'GET', '//evil.example/steal', '--public', '--agent', 'json'],
    ['api', 'GET', '/api/v1/../secret', '--public', '--agent', 'json'],
    ['api', 'GET', '/api/v1/%2e%2e/secret', '--public', '--agent', 'json'],
    ['api', 'GET', '/api/v1/events', '--header', 'Authorization: Bearer spoof', '--public', '--agent', 'json'],
    ['api', 'GET', '/api/v1/events', '--header', 'Host: evil.example', '--public', '--agent', 'json'],
    ['api', 'GET', '/api/v1/events', '--header', 'Cookie: a=b', '--public', '--agent', 'json'],
    ['api', 'GET', '/api/v1/events', '--data', '{"bad":true}', '--public', '--agent', 'json'],
  ];
  try {
    for (const args of badArgs) {
      const stdout = new CapturingWritable();
      const stderr = new CapturingWritable();
      const code = await run(args, makeIo(home, stdout, stderr, fetchMock, {}));
      assert.equal(code, 2, `expected exit 2 for ${args.join(' ')}`);
      const parsed = JSON.parse(stdout.text()) as { ok: boolean };
      assert.equal(parsed.ok, false);
    }
  } finally {
    removeTempDir(home);
  }
});

test('api --public omits authorization header and non-2xx exits 1 without leaking secret', async () => {
  const home = makeTempDir();
  const secret = 'ak_api_secret_no_leak';
  const calls: CapturedCall[] = [];
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: secret,
      apiUrl: 'https://api.soundchecklive.io',
    });

    const pubOut = new CapturingWritable();
    const pubErr = new CapturingWritable();
    const pubFetch = (async (url: string, init?: { method?: string; headers?: Record<string, string> }) => {
      calls.push({ url, method: init?.method ?? 'GET', headers: init?.headers ?? {} });
      return makeResponse(200, JSON.stringify({ cities: [] }));
    }) as unknown as typeof fetch;
    const pubCode = await run(['api', 'GET', '/api/v1/public/directory/cities', '--public', '--agent', 'json'], makeIo(home, pubOut, pubErr, pubFetch, {}));
    assert.equal(pubCode, 0);
    assert.equal(calls[0]?.headers.authorization, undefined);

    const errOut = new CapturingWritable();
    const errErr = new CapturingWritable();
    const errFetch = (async () => makeResponse(500, JSON.stringify({ message: `oops ${secret}` }))) as unknown as typeof fetch;
    const errCode = await run(['api', 'GET', '/api/v1/events', '--agent', 'json'], makeIo(home, errOut, errErr, errFetch, {}));
    assert.equal(errCode, 1);
    assert.ok(!errOut.text().includes(secret));
    assert.ok(!errErr.text().includes(secret));
  } finally {
    removeTempDir(home);
  }
});

test('api supports --raw unwrapped JSON and rejects invalid --timeout values', async () => {
  const home = makeTempDir();
  try {
    const fetchMock = (async () => makeResponse(200, JSON.stringify({ data: { ok: true, id: 'e1' } }))) as unknown as typeof fetch;

    const rawOut = new CapturingWritable();
    const rawErr = new CapturingWritable();
    assert.equal(
      await run(['api', 'GET', '/api/v1/public/directory/cities', '--public', '--raw', '--timeout', '5000'], makeIo(home, rawOut, rawErr, fetchMock, {})),
      0
    );
    assert.deepEqual(JSON.parse(rawOut.text()), { data: { ok: true, id: 'e1' } });

    for (const bad of ['0', 'abc', '999999']) {
      const badOut = new CapturingWritable();
      const badErr = new CapturingWritable();
      assert.equal(
        await run(['api', 'GET', '/api/v1/public/directory/cities', '--public', '--timeout', bad], makeIo(home, badOut, badErr, fetchMock, {})),
        2
      );
      assert.ok(badErr.text().includes('--timeout'));
    }
  } finally {
    removeTempDir(home);
  }
});

test('api honors --help and --dry-run on DELETE without calling fetchImpl', async () => {
  const home = makeTempDir();
  const secret = 'ak_api_dry_run_fixture';
  const fetchMock = (async () => {
    throw new Error('fetchImpl must not be called for --help or --dry-run');
  }) as unknown as typeof fetch;
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: secret,
      apiUrl: 'https://api.soundchecklive.io',
    });
    const helpOut = new CapturingWritable();
    const helpErr = new CapturingWritable();
    assert.equal(await run(['api', 'DELETE', '/api/v1/events/e1', '--help'], makeIo(home, helpOut, helpErr, fetchMock, {})), 0);
    assert.ok(helpOut.text().includes('Usage:'));

    const dryOut = new CapturingWritable();
    const dryErr = new CapturingWritable();
    assert.equal(
      await run(['api', 'DELETE', '/api/v1/events/e1', '--query', 'force=true', '--dry-run', '--agent', 'json'], makeIo(home, dryOut, dryErr, fetchMock, {})),
      0
    );
    assert.ok(!dryOut.text().includes(secret));
    const parsed = JSON.parse(dryOut.text()) as { ok: boolean; dryRun: boolean; method: string; url: string; hasAuthHeader: boolean };
    assert.equal(parsed.ok, true);
    assert.equal(parsed.dryRun, true);
    assert.equal(parsed.method, 'DELETE');
    assert.equal(parsed.url, 'https://api.soundchecklive.io/api/v1/events/e1?force=true');
    assert.equal(parsed.hasAuthHeader, true);
  } finally {
    removeTempDir(home);
  }
});
