import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { runInit } from '../src/commands/init.ts';
import { SKILL_NAME } from '../src/constants.ts';
import type { ClientId } from '../src/types.ts';
import { CapturingWritable, makeTempDir, removeTempDir } from './helpers.ts';

function baseOptions(cwd: string, stdout: CapturingWritable) {
  return {
    clientIds: ['claude-code'] as ClientId[],
    dryRun: false,
    yes: true,
    includePublic: false,
    agent: 'json' as const,
    cwd,
    homeDir: cwd,
    isTTY: false,
    stdin: { on: () => undefined } as unknown as NodeJS.ReadableStream,
    stdout: stdout.stream,
  };
}

test('when the receipt cannot be written, init rolls back every mutation and exits non-zero', async () => {
  const cwd = makeTempDir();
  try {
    mkdirSync(cwd, { recursive: true });
    writeFileSync(path.join(cwd, '.soundchecklive'), 'not a directory', 'utf8');

    const stdout = new CapturingWritable();
    const code = await runInit(baseOptions(cwd, stdout));
    assert.equal(code, 1);

    const doc = JSON.parse(stdout.text()) as Record<string, unknown>;
    assert.equal(doc.mode, 'rolled-back');
    assert.equal(typeof doc.receiptWriteError, 'string');

    assert.ok(!existsSync(path.join(cwd, '.mcp.json')), 'the MCP config write must be rolled back, not left untracked');
    assert.ok(!existsSync(path.join(cwd, '.claude', 'skills', SKILL_NAME)), 'the skill install must be rolled back, not left untracked');
  } finally {
    removeTempDir(cwd);
  }
});

test('a successful init still reports "applied" with no leftover receiptWriteError field', async () => {
  const cwd = makeTempDir();
  try {
    const stdout = new CapturingWritable();
    const code = await runInit(baseOptions(cwd, stdout));
    assert.equal(code, 0);
    const doc = JSON.parse(stdout.text()) as Record<string, unknown>;
    assert.equal(doc.mode, 'applied');
    assert.equal(doc.receiptWriteError, undefined);
    assert.ok(existsSync(path.join(cwd, '.mcp.json')));
    assert.equal(readFileSync(path.join(cwd, '.soundchecklive', 'cli-receipt.json'), 'utf8').length > 0, true);
  } finally {
    removeTempDir(cwd);
  }
});
