import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { runInit } from '../src/commands/init.ts';
import { MEMBER_SERVER_NAME } from '../src/constants.ts';
import type { ClientId } from '../src/types.ts';
import { CapturingWritable, makeTempDir, removeTempDir } from './helpers.ts';

function options(overrides: Partial<Parameters<typeof runInit>[0]>, cwd: string, stdout: CapturingWritable) {
  return {
    clientIds: [] as ClientId[],
    dryRun: true,
    yes: false,
    includePublic: false,
    cwd,
    homeDir: cwd,
    isTTY: false,
    stdin: { on: () => undefined } as unknown as NodeJS.ReadableStream,
    stdout: stdout.stream,
    ...overrides,
  };
}

test('a TTY, non-agent init shows the banner before the plan', async () => {
  const cwd = makeTempDir();
  try {
    const stdout = new CapturingWritable();
    await runInit(options({ clientIds: ['claude-code'], isTTY: true }, cwd, stdout));
    const text = stdout.text();
    assert.ok(text.includes('Soundcheck CLI'));
    assert.ok(text.includes('Live-event ops for your terminal and coding agents'));
  } finally {
    removeTempDir(cwd);
  }
});

test('a non-TTY init never shows the banner', async () => {
  const cwd = makeTempDir();
  try {
    const stdout = new CapturingWritable();
    await runInit(options({ clientIds: ['claude-code'], isTTY: false }, cwd, stdout));
    assert.ok(!stdout.text().includes('Live-event ops for your terminal and coding agents'));
  } finally {
    removeTempDir(cwd);
  }
});

test('a TTY init under --agent never shows the banner, even though it is a terminal', async () => {
  const cwd = makeTempDir();
  try {
    const stdout = new CapturingWritable();
    await runInit(options({ clientIds: ['claude-code'], isTTY: true, agent: 'json' }, cwd, stdout));
    assert.ok(!stdout.text().includes('Live-event ops for your terminal and coding agents'));
  } finally {
    removeTempDir(cwd);
  }
});

test('a successful human-readable apply ends with the keyless agent-session footer', async () => {
  const cwd = makeTempDir();
  try {
    const stdout = new CapturingWritable();
    await runInit(options({ clientIds: ['claude-code'], dryRun: false, yes: true }, cwd, stdout));
    const text = stdout.text();
    assert.ok(text.includes('In a new agent session, ask:'));
    assert.ok(text.includes('soundcheck directory venues --city'));
  } finally {
    removeTempDir(cwd);
  }
});

test('--agent json output never includes the human footer text', async () => {
  const cwd = makeTempDir();
  try {
    const stdout = new CapturingWritable();
    await runInit(options({ clientIds: ['claude-code'], dryRun: false, yes: true, agent: 'json' }, cwd, stdout));
    assert.ok(!stdout.text().includes('In a new agent session'));
  } finally {
    removeTempDir(cwd);
  }
});

test('the Ready summary reports a real conflict honestly, not a blanket Ready', async () => {
  const cwd = makeTempDir();
  try {
    mkdirSync(cwd, { recursive: true });
    writeFileSync(
      path.join(cwd, '.mcp.json'),
      JSON.stringify({ mcpServers: { [MEMBER_SERVER_NAME]: { type: 'http', url: 'https://not-soundcheck.example/mcp' } } }, null, 2),
      'utf8'
    );
    const stdout = new CapturingWritable();
    await runInit(options({ clientIds: ['claude-code'], dryRun: false, yes: true }, cwd, stdout));
    const text = stdout.text();
    assert.ok(text.includes('Needs attention'), 'a client with a real MCP conflict must not show as Ready');
    assert.ok(text.includes('MCP: skipped (conflicting entry present)'));
    assert.ok(!text.includes('MCP: wrote'));
  } finally {
    removeTempDir(cwd);
  }
});

test('the Ready summary reports Ready once everything for that client actually succeeded', async () => {
  const cwd = makeTempDir();
  try {
    const stdout = new CapturingWritable();
    await runInit(options({ clientIds: ['claude-code'], dryRun: false, yes: true }, cwd, stdout));
    const text = stdout.text();
    assert.ok(text.includes('\u2713 Ready'));
    assert.ok(/claude-code\s+MCP: wrote, Skill: wrote/.test(text));
  } finally {
    removeTempDir(cwd);
  }
});
