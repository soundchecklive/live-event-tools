import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import assert from 'node:assert/strict';

import { runInit } from '../src/commands/init.ts';
import { makeTempDir, removeTempDir } from './helpers.ts';

const TRANSCRIPT_PATH = process.env.SOUNDCHECKLIVE_INTERACTIVE_TRANSCRIPT;

function injectedIO() {
  const input = new PassThrough();
  const chunks: string[] = [];
  const output = {
    write(chunk: string) {
      chunks.push(chunk);
      return true;
    },
  } as unknown as NodeJS.WritableStream;
  return { input, output, text: () => chunks.join('') };
}

function typeLine(input: PassThrough, line: string): void {
  input.write(`${line}\n`);
}

test('interactive init: detect -> select by number -> review plan -> confirm -> apply', async () => {
  const cwd = makeTempDir();
  try {
    mkdirSync(path.join(cwd, '.claude'), { recursive: true });
    const { input, output, text } = injectedIO();

    const runPromise = runInit({
      clientIds: [],
      dryRun: false,
      yes: false,
      includePublic: false,
      cwd,
      homeDir: cwd,
      isTTY: true,
      stdin: input,
      stdout: output,
    });

    await new Promise((resolve) => setImmediate(resolve));
    typeLine(input, '1');
    await new Promise((resolve) => setImmediate(resolve));
    typeLine(input, 'y');

    const code = await runPromise;
    input.end();

    const transcript = text();
    assert.equal(code, 0);
    assert.ok(transcript.includes('Soundcheck CLI'), 'banner shown');
    assert.ok(transcript.includes('Detected setup:'), 'detection prompt shown');
    assert.ok(transcript.includes('Which clients should this configure?'), 'selection prompt shown');
    assert.ok(transcript.includes('Apply this plan?'), 'confirmation prompt shown');
    assert.ok(transcript.includes('wrote') || transcript.includes('already up to date'), 'apply result shown');
    assert.ok(transcript.includes('In a new agent session, ask:'), 'footer shown');

    if (TRANSCRIPT_PATH) {
      mkdirSync(path.dirname(TRANSCRIPT_PATH), { recursive: true });
      writeFileSync(
        TRANSCRIPT_PATH,
        [
          '$ soundchecklive init',
          '(simulated keystrokes: "1" then "y")',
          '',
          transcript,
        ].join('\n'),
        'utf8'
      );
    }
  } finally {
    removeTempDir(cwd);
  }
});

test('interactive init: declining the confirmation applies nothing', async () => {
  const cwd = makeTempDir();
  try {
    const { input, output, text } = injectedIO();
    const runPromise = runInit({
      clientIds: ['claude-code'],
      dryRun: false,
      yes: false,
      includePublic: false,
      cwd,
      homeDir: cwd,
      isTTY: true,
      stdin: input,
      stdout: output,
    });
    await new Promise((resolve) => setImmediate(resolve));
    typeLine(input, 'n');
    const code = await runPromise;
    input.end();
    assert.equal(code, 0);
    assert.ok(text().includes('Not applied.'));
  } finally {
    removeTempDir(cwd);
  }
});
