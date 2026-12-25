import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { MEMBER_SERVER_NAME, PUBLIC_SERVER_NAME } from '../src/constants.ts';
import { formatPlan, formatPlanJson, formatPlanMarkdown } from '../src/output.ts';
import { applyPlan, buildPlan } from '../src/plan.ts';
import { makeTempDir, removeTempDir } from './helpers.ts';

const FAKE_SECRET = 'not-a-real-credential-should-never-appear-anywhere-1a2b3c';

test('buildPlan marks a fresh project as "add" for claude-code and cursor', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['claude-code', 'cursor'], cwd, false);
    for (const clientPlan of plan.clientPlans) {
      assert.equal(clientPlan.fileExistsBefore, false);
      assert.equal(clientPlan.changes.length, 1);
      assert.equal(clientPlan.changes[0]?.serverName, MEMBER_SERVER_NAME);
      assert.equal(clientPlan.changes[0]?.action, 'add');
    }
  } finally {
    removeTempDir(cwd);
  }
});

test('buildPlan includes the public server only when requested', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['claude-code'], cwd, true);
    const names = plan.clientPlans[0]?.changes.map((c) => c.serverName);
    assert.deepEqual(names, [MEMBER_SERVER_NAME, PUBLIC_SERVER_NAME]);
  } finally {
    removeTempDir(cwd);
  }
});

test('dry-run planning never writes anything to disk', () => {
  const cwd = makeTempDir();
  try {
    buildPlan(['claude-code', 'cursor', 'codex'], cwd, true);
    formatPlan(buildPlan(['claude-code'], cwd, false));
    const mcpJsonPath = path.join(cwd, '.mcp.json');
    assert.throws(() => readFileSync(mcpJsonPath));
  } finally {
    removeTempDir(cwd);
  }
});

test('a pre-existing matching entry is reported unchanged, not re-added', () => {
  const cwd = makeTempDir();
  try {
    const first = buildPlan(['claude-code'], cwd, false);
    applyPlan(first);
    const second = buildPlan(['claude-code'], cwd, false);
    assert.equal(second.clientPlans[0]?.changes[0]?.action, 'unchanged');
  } finally {
    removeTempDir(cwd);
  }
});

test('a conflicting entry with a credential is never touched, echoed, or recorded', () => {
  const cwd = makeTempDir();
  try {
    mkdirSync(cwd, { recursive: true });
    const existing = {
      mcpServers: {
        [MEMBER_SERVER_NAME]: {
          type: 'http',
          url: 'https://not-soundcheck.example/mcp',
          headers: { Authorization: `Bearer ${FAKE_SECRET}` },
        },
      },
    };
    writeFileSync(path.join(cwd, '.mcp.json'), JSON.stringify(existing, null, 2), 'utf8');

    const plan = buildPlan(['claude-code'], cwd, false);
    const change = plan.clientPlans[0]?.changes[0];
    assert.equal(change?.action, 'conflict');
    assert.equal(change?.currentPresent, true);

    const humanOutput = formatPlan(plan);
    const jsonOutput = formatPlanJson(plan);
    const markdownOutput = formatPlanMarkdown(plan);
    assert.ok(!humanOutput.includes(FAKE_SECRET));
    assert.ok(!jsonOutput.includes(FAKE_SECRET));
    assert.ok(!markdownOutput.includes(FAKE_SECRET));
    assert.ok(!JSON.stringify(plan).includes(FAKE_SECRET));

    const { results, receiptEntries } = applyPlan(plan);
    assert.equal(results[0]?.outcome, 'conflict-skipped');
    assert.deepEqual(results[0]?.conflictingServerNames, [MEMBER_SERVER_NAME]);
    assert.equal(receiptEntries.length, 1);
    assert.equal(receiptEntries[0]?.serverNamesAdded.length, 0);
    assert.ok(receiptEntries[0]?.skillPath, 'the MCP conflict does not block installing the skill');

    const onDisk = readFileSync(path.join(cwd, '.mcp.json'), 'utf8');
    assert.equal(onDisk, JSON.stringify(existing, null, 2));
  } finally {
    removeTempDir(cwd);
  }
});

test('applyPlan refuses a stale plan when the file changed since it was built', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['claude-code'], cwd, false);
    mkdirSync(cwd, { recursive: true });
    writeFileSync(
      path.join(cwd, '.mcp.json'),
      JSON.stringify({ mcpServers: { [MEMBER_SERVER_NAME]: { type: 'http', url: 'https://someone-else.example/mcp' } } }, null, 2),
      'utf8'
    );
    const { results, receiptEntries } = applyPlan(plan);
    assert.equal(results[0]?.outcome, 'stale-skipped');
    assert.equal(receiptEntries.length, 1);
    assert.equal(receiptEntries[0]?.serverNamesAdded.length, 0);
    assert.ok(receiptEntries[0]?.skillPath, 'a stale MCP plan does not block installing the skill');
    const onDisk = readFileSync(path.join(cwd, '.mcp.json'), 'utf8');
    assert.ok(onDisk.includes('someone-else.example'));
  } finally {
    removeTempDir(cwd);
  }
});
