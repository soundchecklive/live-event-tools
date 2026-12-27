import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { run } from '../src/cli.ts';
import { defaultCredentialsPath, saveCredentialsJson } from '../src/credentials.ts';
import { parseMcpJsonRpcPayload } from '../src/mcpClient.ts';
import { CapturingWritable, makeTempDir, removeTempDir } from './helpers.ts';

interface RecordedRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

function makeResponse(status: number, body: string, contentType = 'application/json', headers?: Record<string, string>) {
  const headerMap = new Map<string, string>([['content-type', contentType]]);
  for (const [k, v] of Object.entries(headers ?? {})) {
    headerMap.set(k.toLowerCase(), v);
  }
  return {
    status,
    headers: { get: (name: string) => headerMap.get(name.toLowerCase()) ?? null },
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

const SAMPLE_TOOLS = [
  {
    name: 'list_events',
    title: 'List events',
    description: 'List upcoming gigs for your org',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { limit: { type: 'integer' } } },
  },
  {
    name: 'create_event',
    title: 'Create event',
    description: 'Create a new gig',
    annotations: { readOnlyHint: false },
    inputSchema: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
  },
];

test('parseMcpJsonRpcPayload handles JSON, SSE, CRLF, and multi-event payloads', () => {
  const json = parseMcpJsonRpcPayload('application/json', '{"jsonrpc":"2.0","id":1,"result":{"ok":true}}', 1);
  assert.deepEqual(json, { jsonrpc: '2.0', id: 1, result: { ok: true } });

  const sse = [
    'event: message\r\n',
    'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}\r\n\r\n',
    'event: message\r\n',
    'data: {"jsonrpc":"2.0","id":1,\r\n',
    'data: "result":{"tools":[]}}\r\n\r\n',
  ].join('');
  assert.deepEqual(parseMcpJsonRpcPayload('text/event-stream; charset=utf-8', sse, 1), {
    jsonrpc: '2.0',
    id: 1,
    result: { tools: [] },
  });
});

test('tools list sends bearer token for member calls and returns compact summaries', async () => {
  const home = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const requests: RecordedRequest[] = [];
  const secret = 'ak_member_list_secret';
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: secret,
      apiUrl: 'https://api.soundchecklive.io',
    });
    const fetchMock = (async (url: string, init?: { headers?: Record<string, string>; body?: string }) => {
      requests.push({ url, headers: init?.headers ?? {}, body: init?.body ?? '' });
      const sse = `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: SAMPLE_TOOLS } })}\n\n`;
      return makeResponse(200, sse, 'text/event-stream');
    }) as unknown as typeof fetch;

    const code = await run(['tools', 'list', '--read-only', '--search', 'gigs', '--agent', 'json'], makeIo(home, stdout, stderr, fetchMock, {}));
    assert.equal(code, 0);
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.url, 'https://mcp.soundchecklive.io/mcp');
    assert.equal(requests[0]?.headers.authorization, `Bearer ${secret}`);
    assert.equal(requests[0]?.headers['x-mcp-toolsets'], 'all');
    assert.ok(!stdout.text().includes(secret));

    const parsed = JSON.parse(stdout.text()) as { count: number; tools: Array<Record<string, unknown>> };
    assert.equal(parsed.count, 1);
    assert.equal(parsed.tools[0]?.name, 'list_events');
    assert.equal(parsed.tools[0]?.readOnly, true);
    assert.equal('inputSchema' in (parsed.tools[0] ?? {}), false);
  } finally {
    removeTempDir(home);
  }
});

test('tools list --public omits authorization header and targets public MCP', async () => {
  const home = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const requests: RecordedRequest[] = [];
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: 'ak_should_not_be_sent',
      apiUrl: 'https://api.soundchecklive.io',
    });
    const fetchMock = (async (url: string, init?: { headers?: Record<string, string>; body?: string }) => {
      requests.push({ url, headers: init?.headers ?? {}, body: init?.body ?? '' });
      return makeResponse(200, JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: SAMPLE_TOOLS } }));
    }) as unknown as typeof fetch;

    const code = await run(['tools', 'list', '--public', '--agent', 'json'], makeIo(home, stdout, stderr, fetchMock, {}));
    assert.equal(code, 0);
    assert.equal(requests[0]?.url, 'https://mcp.soundchecklive.io/public/mcp');
    assert.equal(requests[0]?.headers.authorization, undefined);
  } finally {
    removeTempDir(home);
  }
});

test('tools list fails cleanly when unauthenticated for member tier', async () => {
  const home = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const fetchMock = (async () => {
      throw new Error('should not be called');
    }) as unknown as typeof fetch;
    const code = await run(['tools', 'list', '--agent', 'json'], makeIo(home, stdout, stderr, fetchMock, {}));
    assert.equal(code, 1);
    const parsed = JSON.parse(stdout.text()) as Record<string, unknown>;
    assert.equal(parsed.ok, false);
    assert.ok(String(parsed.error).includes('soundcheck login'));
  } finally {
    removeTempDir(home);
  }
});

test('tools schema returns full schema when found and suggests matches when missing', async () => {
  const home = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const fetchMock = (async () =>
      makeResponse(200, JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: SAMPLE_TOOLS } }))) as unknown as typeof fetch;

    const okCode = await run(['tools', 'schema', 'create_event', '--public', '--agent', 'json'], makeIo(home, stdout, stderr, fetchMock, {}));
    assert.equal(okCode, 0);
    const found = JSON.parse(stdout.text()) as { tool: { name: string; inputSchema: Record<string, unknown> } };
    assert.equal(found.tool.name, 'create_event');
    assert.ok(found.tool.inputSchema);

    const out2 = new CapturingWritable();
    const err2 = new CapturingWritable();
    const missCode = await run(['tools', 'schema', 'event', '--public', '--agent', 'json'], makeIo(home, out2, err2, fetchMock, {}));
    assert.equal(missCode, 1);
    const missing = JSON.parse(out2.text()) as { ok: boolean; suggestions: string[] };
    assert.equal(missing.ok, false);
    assert.deepEqual(missing.suggestions, ['list_events', 'create_event']);
  } finally {
    removeTempDir(home);
  }
});

test('call shorthand supports --input, --input-file, and stdin -, unwraps structuredContent', async () => {
  const home = makeTempDir();
  const receivedArgs: unknown[] = [];
  try {
    const fetchMock = (async (_url: string, init?: { body?: string }) => {
      const rpc = JSON.parse(init?.body ?? '{}') as { params?: { arguments?: unknown } };
      receivedArgs.push(rpc.params?.arguments);
      return makeResponse(
        200,
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            structuredContent: { ok: true, data: { events: ['e1'] } },
            content: [{ type: 'text', text: '{"ok":true}' }],
          },
        })
      );
    }) as unknown as typeof fetch;

    const out1 = new CapturingWritable();
    const err1 = new CapturingWritable();
    const code1 = await run(
      ['call', 'list_events', '--public', '--input', '{"limit":5}', '--agent', 'json'],
      makeIo(home, out1, err1, fetchMock, {})
    );
    assert.equal(code1, 0);
    assert.deepEqual(receivedArgs[0], { limit: 5 });
    const parsed1 = JSON.parse(out1.text()) as { ok: boolean; data: { ok: boolean; data: { events: string[] } } };
    assert.equal(parsed1.ok, true);
    assert.deepEqual(parsed1.data.data.events, ['e1']);

    const inputPath = path.join(home, 'args.json');
    writeFileSync(inputPath, '{"limit":2}');
    const out2 = new CapturingWritable();
    const err2 = new CapturingWritable();
    const code2 = await run(
      ['tools', 'call', 'list_events', '--public', '--input-file', inputPath, '--agent', 'json'],
      makeIo(home, out2, err2, fetchMock, {})
    );
    assert.equal(code2, 0);
    assert.deepEqual(receivedArgs[1], { limit: 2 });

    const out3 = new CapturingWritable();
    const err3 = new CapturingWritable();
    const code3 = await run(
      ['tools', 'call', 'list_events', '--public', '--input-file', '-', '--agent', 'json'],
      makeIo(home, out3, err3, fetchMock, {}, '{"limit":3}')
    );
    assert.equal(code3, 0);
    assert.deepEqual(receivedArgs[2], { limit: 3 });
  } finally {
    removeTempDir(home);
  }
});

test('tools call returns exit 1 on isError, 401, 403, and 429 without leaking the API key', async () => {
  const home = makeTempDir();
  const secret = 'ak_test_fixture_value';
  const cases: Array<{ status: number; body: string; headers?: Record<string, string>; expectedCode: string }> = [
    {
      status: 200,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        result: { isError: true, content: [{ type: 'text', text: `failed using ${secret}` }] },
      }),
      expectedCode: 'TOOL_ERROR',
    },
    { status: 401, body: `bad token ${secret}`, expectedCode: 'UNAUTHORIZED' },
    { status: 403, body: JSON.stringify({ error: 'insufficient_scope', message: `readonly ${secret}` }), expectedCode: 'FORBIDDEN' },
    { status: 429, body: JSON.stringify({ message: 'rate limited' }), headers: { 'retry-after': '12' }, expectedCode: 'RATE_LIMITED' },
  ];
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: secret,
      apiUrl: 'https://api.soundchecklive.io',
    });
    for (const item of cases) {
      const stdout = new CapturingWritable();
      const stderr = new CapturingWritable();
      const fetchMock = (async () => makeResponse(item.status, item.body, 'application/json', item.headers)) as unknown as typeof fetch;
      const code = await run(['tools', 'call', 'create_event', '--agent', 'json'], makeIo(home, stdout, stderr, fetchMock, {}));
      assert.equal(code, 1);
      assert.ok(!stdout.text().includes(secret));
      assert.ok(!stderr.text().includes(secret));
      const parsed = JSON.parse(stdout.text()) as { ok: boolean; code: string; error: string };
      assert.equal(parsed.ok, false);
      assert.equal(parsed.code, item.expectedCode);
      if (item.status === 429) {
        assert.ok(parsed.error.includes('12'));
      }
    }
  } finally {
    removeTempDir(home);
  }
});

test('tools list, schema, and call support --raw unwrapped JSON and validate --timeout', async () => {
  const home = makeTempDir();
  try {
    const fetchMock = (async (_url: string, init?: { body?: string }) => {
      const rpc = JSON.parse(init?.body ?? '{}') as { method?: string };
      if (rpc.method === 'tools/list') {
        return makeResponse(200, JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: SAMPLE_TOOLS } }));
      }
      return makeResponse(
        200,
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { structuredContent: { ok: true, data: { items: ['a'] } } },
        })
      );
    }) as unknown as typeof fetch;

    const listOut = new CapturingWritable();
    const listErr = new CapturingWritable();
    assert.equal(await run(['tools', 'list', '--public', '--raw', '--timeout', '5000'], makeIo(home, listOut, listErr, fetchMock, {})), 0);
    const listJson = JSON.parse(listOut.text()) as Array<{ name: string }>;
    assert.equal(Array.isArray(listJson), true);
    assert.equal(listJson[0]?.name, 'list_events');

    const schemaOut = new CapturingWritable();
    const schemaErr = new CapturingWritable();
    assert.equal(await run(['tools', 'schema', 'create_event', '--public', '--raw'], makeIo(home, schemaOut, schemaErr, fetchMock, {})), 0);
    const schemaJson = JSON.parse(schemaOut.text()) as { name: string; inputSchema: unknown };
    assert.equal(schemaJson.name, 'create_event');
    assert.ok(schemaJson.inputSchema);

    const callOut = new CapturingWritable();
    const callErr = new CapturingWritable();
    assert.equal(await run(['call', 'list_events', '--public', '--raw'], makeIo(home, callOut, callErr, fetchMock, {})), 0);
    const callJson = JSON.parse(callOut.text()) as { ok: boolean; data: { items: string[] } };
    assert.deepEqual(callJson, { ok: true, data: { items: ['a'] } });

    for (const bad of ['0', 'abc', '999999']) {
      const badOut = new CapturingWritable();
      const badErr = new CapturingWritable();
      assert.equal(await run(['tools', 'list', '--public', '--timeout', bad], makeIo(home, badOut, badErr, fetchMock, {})), 2);
      assert.ok(badErr.text().includes('--timeout'));
    }
  } finally {
    removeTempDir(home);
  }
});

test('tools call and call shorthand honor --help and --dry-run without calling fetchImpl', async () => {
  const home = makeTempDir();
  const secret = 'ak_dry_run_fixture';
  const fetchMock = (async () => {
    throw new Error('fetchImpl must not be called for --help or --dry-run');
  }) as unknown as typeof fetch;
  try {
    saveCredentialsJson(defaultCredentialsPath(home), {
      apiKey: secret,
      apiUrl: 'https://api.soundchecklive.io',
    });
    for (const args of [
      ['call', 'delete_event', '--help'],
      ['tools', 'call', 'delete_event', '--help'],
    ]) {
      const out = new CapturingWritable();
      const err = new CapturingWritable();
      assert.equal(await run(args, makeIo(home, out, err, fetchMock, {})), 0);
      assert.ok(out.text().includes('Usage:'));
    }
    for (const args of [
      ['call', 'delete_event', '--input', '{"id":"e1"}', '--dry-run', '--agent', 'json'],
      ['tools', 'call', 'delete_event', '--input', '{"id":"e1"}', '--dry-run', '--agent', 'json'],
    ]) {
      const out = new CapturingWritable();
      const err = new CapturingWritable();
      assert.equal(await run(args, makeIo(home, out, err, fetchMock, {})), 0);
      assert.ok(!out.text().includes(secret));
      const parsed = JSON.parse(out.text()) as { ok: boolean; dryRun: boolean; tool: string; hasAuthHeader: boolean };
      assert.equal(parsed.ok, true);
      assert.equal(parsed.dryRun, true);
      assert.equal(parsed.tool, 'delete_event');
      assert.equal(parsed.hasAuthHeader, true);
    }
    const listDryOut = new CapturingWritable();
    const listDryErr = new CapturingWritable();
    assert.equal(await run(['tools', 'list', '--dry-run'], makeIo(home, listDryOut, listDryErr, fetchMock, {})), 2);
  } finally {
    removeTempDir(home);
  }
});
