import { mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';

import type { AgentClaimFetch } from '../src/agentClaims.ts';
import { runLoginCommand } from '../src/commands/login.ts';
import { defaultCredentialsPath } from '../src/credentials.ts';
import { CapturingWritable, makeTempDir, removeTempDir } from './helpers.ts';

const API_URL = 'https://api.soundchecklive.io';
const SECRET = 'TOP_SECRET_VALUE_MUST_NEVER_BE_PRINTED';

const START_BODY = {
  status: 201,
  data: {
    claim_token: 'actk_abc123',
    user_code: '123456',
    verification_uri: 'https://app.soundchecklive.io/agent-claim',
    expires_in: 600,
    interval: 5,
  },
};

function jsonResponse(status: number, body: unknown) {
  return { status, json: async () => body };
}

function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => { t += ms; } };
}

function scriptedFetch(bodies: Array<{ status: number; body: unknown }>): { fetchImpl: AgentClaimFetch; calls: string[] } {
  const calls: string[] = [];
  let i = 0;
  const fetchImpl: AgentClaimFetch = async (url) => {
    calls.push(url);
    const entry = bodies[Math.min(i, bodies.length - 1)];
    i += 1;
    if (!entry) throw new Error('scriptedFetch: no response scripted for this call');
    return jsonResponse(entry.status, entry.body);
  };
  return { fetchImpl, calls };
}

function baseOptions(homeDir: string, stdout: CapturingWritable, stderr: CapturingWritable, fetchImpl: AgentClaimFetch) {
  const clock = fakeClock();
  return {
    stdout: stdout.stream,
    stderr: stderr.stream,
    fetchImpl,
    apiUrl: API_URL,
    homeDir,
    isTTY: false,
    sleep: clock.sleep,
    now: clock.now,
  };
}

test('login: pending then approved saves the key and never prints the secret anywhere', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const { fetchImpl, calls } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 400, body: { status: 400, code: 'authorization_pending', message: 'authorization_pending' } },
      { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'Agent-claimed key', access: 'READ_ONLY' }, secret: SECRET } } },
    ]);
    const code = await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.equal(code, 0);
    assert.ok(calls[0]?.endsWith('/api/v1/agent-claims'));
    assert.ok(calls[1]?.endsWith('/api/v1/agent-claims/token'));

    const combined = stdout.text() + stderr.text();
    assert.ok(!combined.includes(SECRET), 'the raw secret must never reach stdout/stderr');

    const filePath = defaultCredentialsPath(homeDir);
    const saved = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
    assert.equal(saved.SOUNDCHECK_API_KEY, SECRET);
    assert.equal(saved.SOUNDCHECK_API_URL, API_URL);
    assert.equal(statSync(filePath).mode & 0o777, 0o600);

    assert.ok(stdout.text().includes('123456'));
    assert.ok(stdout.text().includes('https://app.soundchecklive.io/agent-claim'));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: verification code and URL are shown before polling begins (flushed immediately)', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const { fetchImpl } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } } },
    ]);
    await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.ok(stdout.chunks[0]?.includes('123456'));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: slow_down backs off instead of hammering the endpoint, then succeeds', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const { fetchImpl, calls } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 400, body: { status: 400, code: 'slow_down', message: 'slow_down' } },
      { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } } },
    ]);
    const code = await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.equal(code, 0);
    assert.equal(calls.length, 3);
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: access_denied stops immediately and reports denial, not a generic error', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const { fetchImpl } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 400, body: { status: 400, code: 'access_denied', message: 'access_denied' } },
    ]);
    const code = await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.equal(code, 1);
    assert.ok(stdout.text().toLowerCase().includes('denied'));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: expired_token stops with a clear "expired" message', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const { fetchImpl } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 400, body: { status: 400, code: 'expired_token', message: 'expired_token' } },
    ]);
    const code = await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.equal(code, 1);
    assert.ok(stdout.text().toLowerCase().includes('expired'));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: never-approved claim times out at expires_in without polling forever', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const shortExpiryStart = {
      status: 201,
      data: { claim_token: 'actk_x', user_code: '123456', verification_uri: 'https://app.soundchecklive.io/agent-claim', expires_in: 10, interval: 5 },
    };
    const { fetchImpl, calls } = scriptedFetch([
      { status: 201, body: shortExpiryStart },
      { status: 400, body: { status: 400, code: 'authorization_pending', message: 'authorization_pending' } },
    ]);
    const code = await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.equal(code, 1);
    assert.ok(stdout.text().toLowerCase().includes('expired'));
    assert.equal(calls.length, 2, 'should stop at the deadline rather than keep polling');
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: a transient network error while polling is retried, not fatal', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    let call = 0;
    const fetchImpl: AgentClaimFetch = async () => {
      call += 1;
      if (call === 1) return jsonResponse(201, START_BODY);
      if (call === 2) throw new Error('ECONNRESET');
      return jsonResponse(200, { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } });
    };
    const code = await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.equal(code, 0);
    assert.equal(call, 3);
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: cancellation (e.g. Ctrl+C) stops polling and never calls poll again', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const controller = new AbortController();
    let pollCalls = 0;
    const fetchImpl: AgentClaimFetch = async (url) => {
      if (url.endsWith('/api/v1/agent-claims/token')) pollCalls += 1;
      return jsonResponse(201, START_BODY);
    };
    const options = {
      ...baseOptions(homeDir, stdout, stderr, fetchImpl),
      signal: controller.signal,
      sleep: async () => {
        controller.abort();
      },
    };
    const code = await runLoginCommand(options);
    assert.equal(code, 130);
    assert.equal(pollCalls, 0);
    assert.ok(stdout.text().toLowerCase().includes('cancel'));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: a rate-limited start (429, no code) is reported clearly, not as a crash', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const fetchImpl: AgentClaimFetch = async () => jsonResponse(429, { status: 429, message: 'Too Many Requests' });
    const code = await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.equal(code, 1);
    assert.ok(stdout.text().toLowerCase().includes('too many'));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: a hostile/compromised backend message is sanitized and the secret is still never saved', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const { fetchImpl } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 500, body: { status: 500, code: 'SERVER_ERROR', message: 'boom\u001b[31mINJECTED\u0007' } },
    ]);
    const code = await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.equal(code, 1);
    assert.ok(!stdout.text().includes('\u001b'));
    assert.ok(!stdout.text().includes('\u0007'));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: a verification_uri that is not a safe http(s) link is never opened, even if the backend sends one', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const hostileStart = {
      status: 201,
      data: { claim_token: 'actk_x', user_code: '123456', verification_uri: 'javascript:alert(1)', expires_in: 600, interval: 5 },
    };
    const { fetchImpl } = scriptedFetch([
      { status: 201, body: hostileStart },
      { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } } },
    ]);
    let opened: string | undefined;
    const code = await runLoginCommand({
      ...baseOptions(homeDir, stdout, stderr, fetchImpl),
      isTTY: true,
      openBrowser: (url: string) => {
        opened = url;
        return true;
      },
    });
    assert.equal(code, 0);
    assert.equal(opened, undefined);
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: opens the browser only when interactive and not --no-open', async () => {
  const cases: Array<{ isTTY: boolean; noOpen: boolean; expectOpened: boolean }> = [
    { isTTY: true, noOpen: false, expectOpened: true },
    { isTTY: false, noOpen: false, expectOpened: false },
    { isTTY: true, noOpen: true, expectOpened: false },
    { isTTY: false, noOpen: true, expectOpened: false },
  ];
  for (const scenario of cases) {
    const homeDir = makeTempDir();
    const stdout = new CapturingWritable();
    const stderr = new CapturingWritable();
    try {
      const { fetchImpl } = scriptedFetch([
        { status: 201, body: START_BODY },
        { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } } },
      ]);
      let opened: string | undefined;
      await runLoginCommand({
        ...baseOptions(homeDir, stdout, stderr, fetchImpl),
        isTTY: scenario.isTTY,
        noOpen: scenario.noOpen,
        openBrowser: (url: string) => {
          opened = url;
          return true;
        },
      });
      assert.equal(opened !== undefined, scenario.expectOpened, JSON.stringify(scenario));
    } finally {
      removeTempDir(homeDir);
    }
  }
});

test('login --agent json prints exactly two documents (awaiting_approval, then result), neither containing the secret', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const { fetchImpl } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } } },
    ]);
    const code = await runLoginCommand({ ...baseOptions(homeDir, stdout, stderr, fetchImpl), agent: 'json' as const });
    assert.equal(code, 0);
    assert.equal(stdout.chunks.length, 2);
    const doc1 = JSON.parse(stdout.chunks[0] ?? '{}') as Record<string, unknown>;
    const doc2 = JSON.parse(stdout.chunks[1] ?? '{}') as Record<string, unknown>;
    assert.equal(doc1.command, 'login');
    assert.equal(doc1.phase, 'awaiting_approval');
    assert.equal(doc1.user_code, '123456');
    assert.equal(doc2.phase, 'result');
    assert.equal(doc2.ok, true);
    assert.ok(!stdout.text().includes(SECRET));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login --agent markdown also prints two documents and never the secret', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const { fetchImpl } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } } },
    ]);
    const code = await runLoginCommand({ ...baseOptions(homeDir, stdout, stderr, fetchImpl), agent: 'markdown' as const });
    assert.equal(code, 0);
    assert.equal(stdout.chunks.length, 2);
    assert.ok(stdout.chunks[0]?.startsWith('# Soundcheck CLI login'));
    assert.ok(!stdout.text().includes(SECRET));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: --env-file saves there instead of the default path, preserving unrelated entries', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const envFile = path.join(homeDir, '.env');
    writeFileSync(envFile, '# keep\nOTHER=1\n');
    const { fetchImpl } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } } },
    ]);
    const code = await runLoginCommand({ ...baseOptions(homeDir, stdout, stderr, fetchImpl), envFile });
    assert.equal(code, 0);
    const content = readFileSync(envFile, 'utf8');
    assert.ok(content.includes('# keep'));
    assert.ok(content.includes('OTHER=1'));
    assert.ok(content.includes(`SOUNDCHECK_API_KEY=${SECRET}`));
  } finally {
    removeTempDir(homeDir);
  }
});

test('login: refuses to save into a credentials path git already tracks, and still never prints the secret', async () => {
  const repoDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const result = spawnSync('git', ['init', '-q'], { cwd: repoDir });
    assert.equal(result.status, 0);
    const envFile = path.join(repoDir, '.env');
    writeFileSync(envFile, 'OTHER=1\n');
    spawnSync('git', ['add', '.env'], { cwd: repoDir });

    const { fetchImpl } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } } },
    ]);
    const code = await runLoginCommand({ ...baseOptions(repoDir, stdout, stderr, fetchImpl), envFile });
    assert.equal(code, 1);
    assert.ok(!stdout.text().includes(SECRET));
    assert.equal(readFileSync(envFile, 'utf8'), 'OTHER=1\n');
    assert.ok(stdout.text().toLowerCase().includes('git'));
  } finally {
    removeTempDir(repoDir);
  }
});

test('login: refuses to save through a symlinked credentials path, and still never prints the secret', async () => {
  const homeDir = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const filePath = defaultCredentialsPath(homeDir);
    mkdirSync(path.dirname(filePath), { recursive: true });
    const elsewhere = path.join(homeDir, 'elsewhere.json');
    writeFileSync(elsewhere, '{}');
    symlinkSync(elsewhere, filePath);

    const { fetchImpl } = scriptedFetch([
      { status: 201, body: START_BODY },
      { status: 200, body: { status: 200, data: { api_key: { id: 'ak_1', name: 'k', access: 'READ_ONLY' }, secret: SECRET } } },
    ]);
    const code = await runLoginCommand(baseOptions(homeDir, stdout, stderr, fetchImpl));
    assert.equal(code, 1);
    assert.ok(!stdout.text().includes(SECRET));
    assert.equal(readFileSync(elsewhere, 'utf8'), '{}');
  } finally {
    removeTempDir(homeDir);
  }
});
