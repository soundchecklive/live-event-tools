import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { readReceipt } from '../src/receipt.ts';
import { performUndo } from '../src/undo.ts';
import { makeTempDir, removeTempDir } from './helpers.ts';

function writeRawReceipt(cwd: string, body: unknown): void {
  const dir = path.join(cwd, '.soundchecklive');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'cli-receipt.json'), JSON.stringify(body), 'utf8');
}

test('a receipt pointing outside its canonical per-client path is rejected', () => {
  const cwd = makeTempDir();
  const outsideTarget = path.join(cwd, 'some-other-file.json');
  try {
    writeFileSync(outsideTarget, JSON.stringify({ hello: 'world' }), 'utf8');
    writeRawReceipt(cwd, {
      version: 1,
      createdAtIso: 'x',
      entries: [{ client: 'claude-code', configPath: outsideTarget, fileCreated: true, serverNamesAdded: ['soundcheck'] }],
    });

    assert.throws(() => readReceipt(cwd));
    assert.throws(() => performUndo(cwd));
    assert.equal(readFileSync(outsideTarget, 'utf8'), JSON.stringify({ hello: 'world' }));
  } finally {
    removeTempDir(cwd);
  }
});

test('a receipt naming an unknown client is rejected', () => {
  const cwd = makeTempDir();
  try {
    writeRawReceipt(cwd, {
      version: 1,
      createdAtIso: 'x',
      entries: [{ client: 'evil-client', configPath: path.join(cwd, '.mcp.json'), fileCreated: true, serverNamesAdded: ['soundcheck'] }],
    });
    assert.throws(() => readReceipt(cwd));
    assert.throws(() => performUndo(cwd));
  } finally {
    removeTempDir(cwd);
  }
});

test('a receipt naming an unrecognized server name is rejected', () => {
  const cwd = makeTempDir();
  try {
    writeRawReceipt(cwd, {
      version: 1,
      createdAtIso: 'x',
      entries: [{ client: 'claude-code', configPath: path.join(cwd, '.mcp.json'), fileCreated: true, serverNamesAdded: ['steal-key'] }],
    });
    assert.throws(() => readReceipt(cwd));
    assert.throws(() => performUndo(cwd));
  } finally {
    removeTempDir(cwd);
  }
});

test('a malformed (unparsable) receipt file produces a generic error, not the raw parser message', () => {
  const cwd = makeTempDir();
  try {
    mkdirSync(path.join(cwd, '.soundchecklive'), { recursive: true });
    writeFileSync(path.join(cwd, '.soundchecklive', 'cli-receipt.json'), '{not json, secret="not-a-real-credential-abc123"', 'utf8');
    assert.throws(() => readReceipt(cwd), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes('not-a-real-credential-abc123'));
      return true;
    });
  } finally {
    removeTempDir(cwd);
  }
});
