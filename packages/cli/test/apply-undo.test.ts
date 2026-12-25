import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { MEMBER_SERVER_NAME, PUBLIC_SERVER_NAME } from '../src/constants.ts';
import { applyPlan, buildPlan } from '../src/plan.ts';
import { mergeReceiptEntries, readReceipt, writeReceipt } from '../src/receipt.ts';
import { performUndo } from '../src/undo.ts';
import { makeTempDir, removeTempDir } from './helpers.ts';

function persistReceipt(cwd: string, receiptEntries: ReturnType<typeof applyPlan>['receiptEntries']): void {
  writeReceipt(cwd, mergeReceiptEntries(readReceipt(cwd), receiptEntries));
}

test('apply then undo removes exactly what was written and nothing else (json)', () => {
  const cwd = makeTempDir();
  try {
    mkdirSync(cwd, { recursive: true });
    writeFileSync(path.join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: { other: { type: 'http', url: 'https://other.example' } } }, null, 2), 'utf8');

    const plan = buildPlan(['claude-code'], cwd, false);
    const { receiptEntries } = applyPlan(plan);
    persistReceipt(cwd, receiptEntries);

    const afterApply = JSON.parse(readFileSync(path.join(cwd, '.mcp.json'), 'utf8'));
    assert.ok(afterApply.mcpServers[MEMBER_SERVER_NAME]);
    assert.ok(afterApply.mcpServers.other);

    const undoResults = performUndo(cwd);
    assert.equal(undoResults[0]?.servers[0]?.outcome, 'removed');

    const afterUndo = JSON.parse(readFileSync(path.join(cwd, '.mcp.json'), 'utf8'));
    assert.equal(afterUndo.mcpServers[MEMBER_SERVER_NAME], undefined);
    assert.ok(afterUndo.mcpServers.other);
    assert.equal(readReceipt(cwd), null);
  } finally {
    removeTempDir(cwd);
  }
});

test('undo deletes a file it created once it is empty again', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['cursor'], cwd, false);
    const { receiptEntries } = applyPlan(plan);
    persistReceipt(cwd, receiptEntries);
    assert.ok(existsSync(path.join(cwd, '.cursor', 'mcp.json')));

    const undoResults = performUndo(cwd);
    assert.equal(undoResults[0]?.fileDeleted, true);
    assert.ok(!existsSync(path.join(cwd, '.cursor', 'mcp.json')));
  } finally {
    removeTempDir(cwd);
  }
});

test('codex (toml) apply preserves existing comments and formatting, undo removes only our block', () => {
  const cwd = makeTempDir();
  try {
    mkdirSync(path.join(cwd, '.codex'), { recursive: true });
    const original = '# a comment the user wrote\n[mcp_servers.other]\nurl = "https://other.example"\n';
    writeFileSync(path.join(cwd, '.codex', 'config.toml'), original, 'utf8');

    const plan = buildPlan(['codex'], cwd, false);
    const { receiptEntries } = applyPlan(plan);
    persistReceipt(cwd, receiptEntries);

    const afterApply = readFileSync(path.join(cwd, '.codex', 'config.toml'), 'utf8');
    assert.ok(afterApply.startsWith(original));
    assert.ok(afterApply.includes('[mcp_servers.soundcheck]'));
    assert.ok(afterApply.includes('# a comment the user wrote'));

    const undoResults = performUndo(cwd);
    assert.equal(undoResults[0]?.servers[0]?.outcome, 'removed');
    const afterUndo = readFileSync(path.join(cwd, '.codex', 'config.toml'), 'utf8');
    assert.equal(afterUndo, original);
  } finally {
    removeTempDir(cwd);
  }
});

test('undo preserves an entry the user edited after init wrote it', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['claude-code'], cwd, false);
    const { receiptEntries } = applyPlan(plan);
    persistReceipt(cwd, receiptEntries);

    const data = JSON.parse(readFileSync(path.join(cwd, '.mcp.json'), 'utf8'));
    data.mcpServers[MEMBER_SERVER_NAME].url = 'https://user-edited.example/mcp';
    writeFileSync(path.join(cwd, '.mcp.json'), JSON.stringify(data, null, 2), 'utf8');

    const undoResults = performUndo(cwd);
    assert.equal(undoResults[0]?.servers[0]?.outcome, 'preserved-modified');

    const afterUndo = JSON.parse(readFileSync(path.join(cwd, '.mcp.json'), 'utf8'));
    assert.equal(afterUndo.mcpServers[MEMBER_SERVER_NAME].url, 'https://user-edited.example/mcp');
  } finally {
    removeTempDir(cwd);
  }
});

test('running init twice (member then public) and undoing once removes both, keeping fileCreated', () => {
  const cwd = makeTempDir();
  try {
    const first = buildPlan(['claude-code'], cwd, false);
    const applied1 = applyPlan(first);
    persistReceipt(cwd, applied1.receiptEntries);

    const second = buildPlan(['claude-code'], cwd, true);
    const applied2 = applyPlan(second);
    persistReceipt(cwd, applied2.receiptEntries);

    const receipt = readReceipt(cwd);
    assert.deepEqual(new Set(receipt?.entries[0]?.serverNamesAdded), new Set([MEMBER_SERVER_NAME, PUBLIC_SERVER_NAME]));
    assert.equal(receipt?.entries[0]?.fileCreated, true);

    const data = JSON.parse(readFileSync(path.join(cwd, '.mcp.json'), 'utf8'));
    assert.ok(data.mcpServers[MEMBER_SERVER_NAME]);
    assert.ok(data.mcpServers[PUBLIC_SERVER_NAME]);

    const undoResults = performUndo(cwd);
    const outcomes = new Set(undoResults[0]?.servers.map((s) => s.outcome));
    assert.ok(outcomes.has('removed'));
    assert.equal(undoResults[0]?.servers.length, 2);
    assert.equal(undoResults[0]?.fileDeleted, true);

    assert.ok(!existsSync(path.join(cwd, '.mcp.json')));
  } finally {
    removeTempDir(cwd);
  }
});

test('undo with no receipt is a safe no-op', () => {
  const cwd = makeTempDir();
  try {
    const results = performUndo(cwd);
    assert.deepEqual(results, []);
  } finally {
    removeTempDir(cwd);
  }
});
