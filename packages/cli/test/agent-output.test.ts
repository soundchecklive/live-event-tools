import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { run } from '../src/cli.ts';
import { MEMBER_SERVER_NAME } from '../src/constants.ts';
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
      throw new Error('network disabled in this test');
    }) as unknown as typeof fetch,
  };
}

function parseSingleJsonDoc(text: string): unknown {
  const trimmed = text.trim();
  assert.equal(trimmed.indexOf('{'), 0, `expected output to start with a single JSON object, got: ${text}`);
  const parsed = JSON.parse(trimmed);
  return parsed;
}

test('--agent json for "init" with no clients is exactly one JSON document', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['init', '--agent', 'json'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 0);
    const doc = parseSingleJsonDoc(stdout.text()) as Record<string, unknown>;
    assert.equal(doc.command, 'init');
    assert.equal(doc.mode, 'detect');
  } finally {
    removeTempDir(cwd);
  }
});

test('--agent json for "init --client claude-code --dry-run" is exactly one JSON document and writes nothing', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['init', '--client', 'claude-code', '--dry-run', '--agent', 'json'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 0);
    const doc = parseSingleJsonDoc(stdout.text()) as Record<string, unknown>;
    assert.equal(doc.command, 'init');
    assert.equal(doc.mode, 'dry-run');
    assert.throws(() => readFileSync(path.join(cwd, '.mcp.json')));
  } finally {
    removeTempDir(cwd);
  }
});

test('--agent json for "init --client claude-code" without --yes is exactly one JSON document, no writes', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['init', '--client', 'claude-code', '--agent', 'json'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 0);
    const doc = parseSingleJsonDoc(stdout.text()) as Record<string, unknown>;
    assert.equal(doc.mode, 'awaiting-approval');
    assert.throws(() => readFileSync(path.join(cwd, '.mcp.json')));
  } finally {
    removeTempDir(cwd);
  }
});

test('--agent json for "init --client claude-code --yes" is exactly one JSON document covering plan and results', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['init', '--client', 'claude-code', '--yes', '--agent', 'json'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 0);
    const doc = parseSingleJsonDoc(stdout.text()) as Record<string, unknown>;
    assert.equal(doc.mode, 'applied');
    assert.ok(doc.plan);
    assert.ok(doc.results);
    const written = JSON.parse(readFileSync(path.join(cwd, '.mcp.json'), 'utf8'));
    assert.ok(written.mcpServers[MEMBER_SERVER_NAME]);
  } finally {
    removeTempDir(cwd);
  }
});

test('--agent json for an invalid --client value is exactly one JSON error document', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['init', '--client', 'not-a-real-client', '--agent', 'json'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 1);
    const doc = parseSingleJsonDoc(stderr.text()) as Record<string, unknown>;
    assert.equal(doc.command, 'error');
    assert.equal(typeof doc.error, 'string');
  } finally {
    removeTempDir(cwd);
  }
});

test('--agent json undo output is exactly one JSON document', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const code = await run(['undo', '--agent', 'json'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 0);
    const doc = parseSingleJsonDoc(stdout.text()) as Record<string, unknown>;
    assert.equal(doc.command, 'undo');
    assert.deepEqual(doc.results, []);
  } finally {
    removeTempDir(cwd);
  }
});

test('a tampered receipt surfaces as a single JSON error document under --agent json, not a crash dump', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  try {
    const dir = path.join(cwd, '.soundchecklive');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'cli-receipt.json'),
      JSON.stringify({ version: 1, createdAtIso: 'x', entries: [{ client: 'nope', configPath: 'x', fileCreated: true, serverNamesAdded: [] }] }),
      'utf8'
    );
    const code = await run(['undo', '--agent', 'json'], baseIo(cwd, stdout, stderr));
    assert.equal(code, 1);
    const doc = parseSingleJsonDoc(stderr.text()) as Record<string, unknown>;
    assert.equal(doc.command, 'error');
  } finally {
    removeTempDir(cwd);
  }
});

test('--agent markdown for doctor does not throw and returns one document', async () => {
  const cwd = makeTempDir();
  const stdout = new CapturingWritable();
  const stderr = new CapturingWritable();
  const io = baseIo(cwd, stdout, stderr);
  io.fetchImpl = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;
  try {
    const code = await run(['doctor', '--agent', 'markdown'], io);
    assert.equal(code, 1);
    assert.ok(stdout.text().startsWith('# Soundcheck CLI doctor'));
  } finally {
    removeTempDir(cwd);
  }
});
