import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { detectClients } from '../src/clients.ts';
import { makeTempDir, removeTempDir } from './helpers.ts';

function withEmptyPath<T>(run: () => T): T {
  const original = process.env.PATH;
  process.env.PATH = '';
  try {
    return run();
  } finally {
    process.env.PATH = original;
  }
}

test('detectClients reports nothing present in an empty project', () => {
  const cwd = makeTempDir();
  const home = makeTempDir();
  try {
    const detections = withEmptyPath(() => detectClients(cwd, home));
    assert.equal(detections.length, 8);
    for (const detection of detections) assert.equal(detection.present, false);
  } finally {
    removeTempDir(cwd);
    removeTempDir(home);
  }
});

test('detectClients finds .claude/, .cursor/ and .codex/ in the project', () => {
  const cwd = makeTempDir();
  const home = makeTempDir();
  try {
    mkdirSync(path.join(cwd, '.claude'));
    mkdirSync(path.join(cwd, '.cursor'));
    mkdirSync(path.join(cwd, '.codex'));
    const detections = withEmptyPath(() => detectClients(cwd, home));
    const byId = new Map(detections.map((d) => [d.id, d.present]));
    assert.equal(byId.get('claude-code'), true);
    assert.equal(byId.get('cursor'), true);
    assert.equal(byId.get('codex'), true);
    assert.equal(byId.get('gemini-cli'), false);
    assert.equal(byId.get('opencode'), false);
    assert.equal(byId.get('pi'), false);
    assert.equal(byId.get('hermes'), false);
    assert.equal(byId.get('openclaw'), false);
  } finally {
    removeTempDir(cwd);
    removeTempDir(home);
  }
});

test('detectClients finds an existing project .mcp.json for claude-code', () => {
  const cwd = makeTempDir();
  const home = makeTempDir();
  try {
    writeFileSync(path.join(cwd, '.mcp.json'), '{}\n', 'utf8');
    const [claudeCode] = withEmptyPath(() => detectClients(cwd, home));
    assert.equal(claudeCode?.present, true);
  } finally {
    removeTempDir(cwd);
    removeTempDir(home);
  }
});

test('detectClients finds gemini-cli, opencode, pi, hermes and openclaw', () => {
  const cwd = makeTempDir();
  const home = makeTempDir();
  try {
    mkdirSync(path.join(cwd, '.gemini'));
    mkdirSync(path.join(cwd, '.opencode'));
    mkdirSync(path.join(home, '.pi'));
    mkdirSync(path.join(cwd, '.hermes'));
    mkdirSync(path.join(home, '.openclaw'));
    const detections = withEmptyPath(() => detectClients(cwd, home));
    const byId = new Map(detections.map((d) => [d.id, d.present]));
    assert.equal(byId.get('gemini-cli'), true);
    assert.equal(byId.get('opencode'), true);
    assert.equal(byId.get('pi'), true);
    assert.equal(byId.get('hermes'), true);
    assert.equal(byId.get('openclaw'), true);
  } finally {
    removeTempDir(cwd);
    removeTempDir(home);
  }
});

test('detectClients finds cursor/codex from the home directory', () => {
  const cwd = makeTempDir();
  const home = makeTempDir();
  try {
    mkdirSync(path.join(home, '.cursor'));
    mkdirSync(path.join(home, '.codex'));
    const detections = withEmptyPath(() => detectClients(cwd, home));
    const byId = new Map(detections.map((d) => [d.id, d]));
    assert.equal(byId.get('cursor')?.present, true);
    assert.equal(byId.get('codex')?.present, true);
    assert.equal(byId.get('claude-code')?.present, false);
  } finally {
    removeTempDir(cwd);
    removeTempDir(home);
  }
});
