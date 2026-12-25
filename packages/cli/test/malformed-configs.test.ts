import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { readJsonConfig } from '../src/config/json.ts';
import { readTomlConfig } from '../src/config/toml.ts';
import { buildPlan } from '../src/plan.ts';
import { makeTempDir, removeTempDir } from './helpers.ts';

const FAKE_SECRET = 'not-a-real-credential-should-never-leak-9f8e7d6c';

test('a malformed JSON config with an embedded secret never leaks it through the error', () => {
  const cwd = makeTempDir();
  try {
    const configPath = path.join(cwd, '.mcp.json');
    writeFileSync(configPath, `{"mcpServers": {"x": {"token": "${FAKE_SECRET}" <-- broken`, 'utf8');
    assert.throws(() => readJsonConfig(configPath), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes(FAKE_SECRET));
      return true;
    });
    assert.throws(() => buildPlan(['claude-code'], cwd, false), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes(FAKE_SECRET));
      return true;
    });
  } finally {
    removeTempDir(cwd);
  }
});

test('a malformed TOML config with an embedded secret never leaks it through the error', () => {
  const cwd = makeTempDir();
  try {
    mkdirSync(path.join(cwd, '.codex'), { recursive: true });
    const configPath = path.join(cwd, '.codex', 'config.toml');
    writeFileSync(configPath, `[mcp_servers.x\ntoken = "${FAKE_SECRET}"\n`, 'utf8');
    assert.throws(() => readTomlConfig(configPath), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes(FAKE_SECRET));
      return true;
    });
    assert.throws(() => buildPlan(['codex'], cwd, false), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes(FAKE_SECRET));
      return true;
    });
  } finally {
    removeTempDir(cwd);
  }
});
