import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { clientById } from '../src/clients.ts';
import { SKILL_NAME } from '../src/constants.ts';
import { applyPlan, buildPlan } from '../src/plan.ts';
import { mergeReceiptEntries, readReceipt, writeReceipt } from '../src/receipt.ts';
import { buildSkillMarkdown } from '../src/skill.ts';
import { performUndo } from '../src/undo.ts';
import { makeTempDir, removeTempDir } from './helpers.ts';

function persist(cwd: string, receiptEntries: ReturnType<typeof applyPlan>['receiptEntries']): void {
  writeReceipt(cwd, mergeReceiptEntries(readReceipt(cwd), receiptEntries));
}

test('init installs the bundled skill for claude-code and undo removes it unchanged', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['claude-code'], cwd, false);
    const { results, receiptEntries } = applyPlan(plan);
    persist(cwd, receiptEntries);

    const skillPath = path.join(cwd, '.claude', 'skills', SKILL_NAME, 'SKILL.md');
    assert.ok(existsSync(skillPath));
    assert.equal(readFileSync(skillPath, 'utf8'), buildSkillMarkdown());
    const skillResult = results[0]?.artifacts.find((a) => a.kind === 'skill');
    assert.equal(skillResult?.outcome, 'wrote');

    const undoResults = performUndo(cwd);
    const skillUndo = undoResults[0]?.artifacts.find((a) => a.kind === 'skill');
    assert.equal(skillUndo?.outcome, 'removed');
    assert.ok(!existsSync(skillPath));
  } finally {
    removeTempDir(cwd);
  }
});

test('undo preserves a skill file the user edited after init wrote it', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['claude-code'], cwd, false);
    const { receiptEntries } = applyPlan(plan);
    persist(cwd, receiptEntries);

    const skillPath = path.join(cwd, '.claude', 'skills', SKILL_NAME, 'SKILL.md');
    writeFileSync(skillPath, `${readFileSync(skillPath, 'utf8')}\nuser addition\n`, 'utf8');

    const undoResults = performUndo(cwd);
    const skillUndo = undoResults[0]?.artifacts.find((a) => a.kind === 'skill');
    assert.equal(skillUndo?.outcome, 'preserved-modified');
    assert.ok(existsSync(skillPath));
  } finally {
    removeTempDir(cwd);
  }
});

test('init writes a dedicated Cursor rule file as the routing note, and undo removes it unchanged', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['cursor'], cwd, false);
    const { results, receiptEntries } = applyPlan(plan);
    persist(cwd, receiptEntries);

    const notePath = path.join(cwd, '.cursor', 'rules', 'soundcheck-live.mdc');
    assert.ok(existsSync(notePath));
    const noteResult = results[0]?.artifacts.find((a) => a.kind === 'routing-note');
    assert.equal(noteResult?.outcome, 'wrote');

    const undoResults = performUndo(cwd);
    const noteUndo = undoResults[0]?.artifacts.find((a) => a.kind === 'routing-note');
    assert.equal(noteUndo?.outcome, 'removed');
    assert.ok(!existsSync(notePath));
  } finally {
    removeTempDir(cwd);
  }
});

test('init appends a routing-note block to an existing codex AGENTS.md and undo preserves the rest', () => {
  const cwd = makeTempDir();
  try {
    mkdirSync(cwd, { recursive: true });
    const original = '# Project AGENTS.md\n\nSome rules the user already wrote.\n';
    writeFileSync(path.join(cwd, 'AGENTS.md'), original, 'utf8');

    const plan = buildPlan(['codex'], cwd, false);
    const { receiptEntries } = applyPlan(plan);
    persist(cwd, receiptEntries);

    const afterApply = readFileSync(path.join(cwd, 'AGENTS.md'), 'utf8');
    assert.ok(afterApply.startsWith(original));
    assert.ok(afterApply.includes('soundchecklive:start'));

    const undoResults = performUndo(cwd);
    const noteUndo = undoResults[0]?.artifacts.find((a) => a.kind === 'routing-note');
    assert.equal(noteUndo?.outcome, 'removed');
    const afterUndo = readFileSync(path.join(cwd, 'AGENTS.md'), 'utf8');
    assert.equal(afterUndo, original);
  } finally {
    removeTempDir(cwd);
  }
});

test('codex AGENTS.md is deleted on undo only if this tool created it from nothing', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['codex'], cwd, false);
    const { receiptEntries } = applyPlan(plan);
    persist(cwd, receiptEntries);
    assert.ok(existsSync(path.join(cwd, 'AGENTS.md')));

    const undoResults = performUndo(cwd);
    const noteUndo = undoResults[0]?.artifacts.find((a) => a.kind === 'routing-note');
    assert.equal(noteUndo?.outcome, 'removed');
    assert.ok(!existsSync(path.join(cwd, 'AGENTS.md')));
  } finally {
    removeTempDir(cwd);
  }
});

test('opencode has no MCP support but gets the skill and an AGENTS.md routing note', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['opencode'], cwd, false);
    assert.equal(plan.clientPlans[0]?.configPath, null);
    assert.equal(plan.clientPlans[0]?.changes.length, 0);

    const { results, receiptEntries } = applyPlan(plan);
    assert.equal(results[0]?.configPath, null);
    assert.equal(results[0]?.outcome, 'no-op');
    persist(cwd, receiptEntries);

    assert.ok(existsSync(path.join(cwd, '.opencode', 'skills', SKILL_NAME, 'SKILL.md')));
    assert.ok(existsSync(path.join(cwd, 'AGENTS.md')));
  } finally {
    removeTempDir(cwd);
  }
});

test('pi, hermes and openclaw are skill-only: no MCP, no routing note, shared .agents/skills', () => {
  for (const id of ['pi', 'hermes', 'openclaw'] as const) {
    const cwd = makeTempDir();
    try {
      const plan = buildPlan([id], cwd, false);
      assert.equal(plan.clientPlans[0]?.configPath, null);
      assert.equal(plan.clientPlans[0]?.artifacts.some((a) => a.kind === 'routing-note'), false);
      const { receiptEntries } = applyPlan(plan);
      persist(cwd, receiptEntries);
      assert.ok(existsSync(path.join(cwd, '.agents', 'skills', SKILL_NAME, 'SKILL.md')), `${id} should install the shared .agents/skills skill`);
    } finally {
      removeTempDir(cwd);
    }
  }
});

test('selecting pi, hermes and openclaw together writes the shared skill once, with no stale-skipped', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['pi', 'hermes', 'openclaw'], cwd, false);
    const { results } = applyPlan(plan);
    for (const result of results) {
      for (const artifact of result.artifacts) {
        assert.notEqual(artifact.outcome, 'stale-skipped', `${result.client} ${artifact.kind} should not be stale-skipped just because another selected client already wrote it`);
      }
    }
    const wroteCount = results.filter((r) => r.artifacts.some((a) => a.outcome === 'wrote')).length;
    assert.equal(wroteCount, 1, 'exactly one client should have actually written the shared skill file');
    const noOpCount = results.filter((r) => r.artifacts.some((a) => a.outcome === 'no-op')).length;
    assert.equal(noOpCount, 2);
    assert.equal(readFileSync(path.join(cwd, '.agents', 'skills', SKILL_NAME, 'SKILL.md'), 'utf8'), buildSkillMarkdown());
  } finally {
    removeTempDir(cwd);
  }
});

test('selecting codex and opencode together appends one AGENTS.md block, with no stale-skipped', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['codex', 'opencode'], cwd, false);
    const { results } = applyPlan(plan);
    for (const result of results) {
      for (const artifact of result.artifacts) {
        assert.notEqual(artifact.outcome, 'stale-skipped');
      }
    }
    const agentsMd = readFileSync(path.join(cwd, 'AGENTS.md'), 'utf8');
    assert.equal((agentsMd.match(/soundchecklive:start/g) ?? []).length, 1, 'the block must appear exactly once, not duplicated per client');
  } finally {
    removeTempDir(cwd);
  }
});

test('repeating init after undo on the same shared paths is clean: no duplicate blocks, no leftover files', () => {
  const cwd = makeTempDir();
  try {
    for (let round = 0; round < 2; round += 1) {
      const plan = buildPlan(['pi', 'hermes', 'openclaw', 'codex', 'opencode'], cwd, false);
      const { receiptEntries } = applyPlan(plan);
      persist(cwd, receiptEntries);
      const agentsMd = readFileSync(path.join(cwd, 'AGENTS.md'), 'utf8');
      assert.equal((agentsMd.match(/soundchecklive:start/g) ?? []).length, 1);
      const undoResults = performUndo(cwd);
      for (const result of undoResults) {
        for (const artifact of result.artifacts) {
          assert.notEqual(artifact.outcome, 'preserved-modified', `round ${round}: ${result.client} ${artifact.kind} should round-trip cleanly`);
        }
      }
      assert.ok(!existsSync(path.join(cwd, 'AGENTS.md')));
      assert.ok(!existsSync(path.join(cwd, '.agents', 'skills', SKILL_NAME)));
    }
  } finally {
    removeTempDir(cwd);
  }
});

const ALL_CLIENTS = ['claude-code', 'cursor', 'codex', 'gemini-cli', 'opencode', 'pi', 'hermes', 'openclaw'] as const;

test('all eight clients together in one init: everything that can succeed does, nothing stale-skipped', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan([...ALL_CLIENTS], cwd, true);
    const { results, receiptEntries } = applyPlan(plan);
    persist(cwd, receiptEntries);

    assert.equal(results.length, ALL_CLIENTS.length);
    for (const result of results) {
      assert.notEqual(result.outcome, 'stale-skipped', `${result.client} MCP should not be stale-skipped on a clean checkout`);
      for (const artifact of result.artifacts) {
        assert.notEqual(artifact.outcome, 'stale-skipped', `${result.client} ${artifact.kind} should not be stale-skipped on a clean checkout`);
        assert.notEqual(artifact.outcome, 'conflict-skipped', `${result.client} ${artifact.kind} should not conflict on a clean checkout`);
      }
    }

    assert.ok(existsSync(path.join(cwd, '.mcp.json')));
    assert.ok(existsSync(path.join(cwd, '.cursor', 'mcp.json')));
    assert.ok(existsSync(path.join(cwd, '.codex', 'config.toml')));
    assert.ok(existsSync(path.join(cwd, '.gemini', 'settings.json')));
    assert.ok(existsSync(path.join(cwd, '.claude', 'skills', SKILL_NAME, 'SKILL.md')));
    assert.ok(existsSync(path.join(cwd, '.gemini', 'skills', SKILL_NAME, 'SKILL.md')));
    assert.ok(existsSync(path.join(cwd, '.opencode', 'skills', SKILL_NAME, 'SKILL.md')));
    assert.ok(existsSync(path.join(cwd, '.agents', 'skills', SKILL_NAME, 'SKILL.md')));
    assert.ok(existsSync(path.join(cwd, 'AGENTS.md')));
    assert.ok(existsSync(path.join(cwd, 'GEMINI.md')));
    assert.ok(existsSync(path.join(cwd, '.cursor', 'rules', 'soundcheck-live.mdc')));

    const agentsMd = readFileSync(path.join(cwd, 'AGENTS.md'), 'utf8');
    assert.equal((agentsMd.match(/soundchecklive:start/g) ?? []).length, 1, 'codex and opencode share AGENTS.md: the block must appear once');

    const receipt = readReceipt(cwd);
    assert.ok(receipt !== null);
    const clientsInReceipt = new Set(receipt.entries.map((entry) => entry.client));
    assert.equal(clientsInReceipt.size, receipt.entries.length, 'no client should appear twice in the receipt');
    for (const id of ALL_CLIENTS) {
      const client = clientById(id);
      const ownsSomethingUnshared = Boolean(client.mcp) || id === 'claude-code' || id === 'gemini-cli' || id === 'opencode';
      if (ownsSomethingUnshared) assert.ok(clientsInReceipt.has(id), `${id} should have its own receipt entry`);
    }
    assert.ok(
      clientsInReceipt.has('pi') || clientsInReceipt.has('hermes') || clientsInReceipt.has('openclaw'),
      'exactly one of the clients sharing .agents/skills should own that receipt entry'
    );
  } finally {
    removeTempDir(cwd);
  }
});

test('all eight clients, three init/undo cycles: idempotent, no ownership drift, nothing left behind', () => {
  const cwd = makeTempDir();
  try {
    for (let round = 0; round < 3; round += 1) {
      const plan = buildPlan([...ALL_CLIENTS], cwd, round % 2 === 0);
      const { results, receiptEntries } = applyPlan(plan);
      for (const result of results) {
        for (const artifact of result.artifacts) {
          assert.notEqual(artifact.outcome, 'stale-skipped', `round ${round}: ${result.client} ${artifact.kind}`);
        }
      }
      persist(cwd, receiptEntries);
      assert.equal((readFileSync(path.join(cwd, 'AGENTS.md'), 'utf8').match(/soundchecklive:start/g) ?? []).length, 1, `round ${round}`);
      assert.equal((readFileSync(path.join(cwd, 'GEMINI.md'), 'utf8').match(/soundchecklive:start/g) ?? []).length, 1, `round ${round}`);

      const undoResults = performUndo(cwd);
      for (const result of undoResults) {
        for (const artifact of result.artifacts) {
          assert.notEqual(artifact.outcome, 'preserved-modified', `round ${round}: ${result.client} ${artifact.kind} did not round-trip`);
        }
        for (const server of result.servers) {
          assert.notEqual(server.outcome, 'preserved-modified', `round ${round}: ${result.client} server did not round-trip`);
        }
      }

      assert.ok(!existsSync(path.join(cwd, 'AGENTS.md')), `round ${round}: AGENTS.md should be fully removed`);
      assert.ok(!existsSync(path.join(cwd, 'GEMINI.md')), `round ${round}: GEMINI.md should be fully removed`);
      assert.ok(!existsSync(path.join(cwd, '.mcp.json')), `round ${round}`);
      assert.ok(!existsSync(path.join(cwd, '.agents', 'skills')), `round ${round}: shared skills dir should be cleaned up`);
      assert.ok(!existsSync(path.join(cwd, '.cursor', 'rules')), `round ${round}: cursor rules dir should be cleaned up`);
      assert.equal(readReceipt(cwd), null, `round ${round}`);
    }
  } finally {
    removeTempDir(cwd);
  }
});

test('gemini-cli gets an MCP entry (httpUrl), a skill, and a GEMINI.md routing note', () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['gemini-cli'], cwd, false);
    const { receiptEntries } = applyPlan(plan);
    persist(cwd, receiptEntries);

    const configPath = path.join(cwd, '.gemini', 'settings.json');
    const config = JSON.parse(readFileSync(configPath, 'utf8')) as { mcpServers: Record<string, { httpUrl?: string }> };
    assert.ok(config.mcpServers.soundcheck?.httpUrl?.startsWith('https://'));
    assert.ok(existsSync(path.join(cwd, '.gemini', 'skills', SKILL_NAME, 'SKILL.md')));
    assert.ok(existsSync(path.join(cwd, 'GEMINI.md')));
  } finally {
    removeTempDir(cwd);
  }
});
