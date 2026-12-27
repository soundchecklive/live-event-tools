#!/usr/bin/env node
import os from 'node:os';

import { run } from '../src/cli.ts';

function ignoreBrokenPipe(stream: NodeJS.WriteStream): void {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') return;
    throw error;
  });
}

function flushStream(stream: NodeJS.WriteStream): Promise<void> {
  if (stream.destroyed || !stream.writable) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      stream.off('close', done);
      stream.off('error', done);
      resolve();
    };
    stream.once('close', done);
    stream.once('error', done);
    stream.write('', () => done());
  });
}

ignoreBrokenPipe(process.stdout);
ignoreBrokenPipe(process.stderr);

const controller = new AbortController();
const onSigint = () => controller.abort();
process.once('SIGINT', onSigint);

const exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  homeDir: os.homedir(),
  isTTY: process.stdin.isTTY === true && process.stdout.isTTY === true,
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  fetchImpl: fetch,
  env: process.env,
  signal: controller.signal,
});

process.off('SIGINT', onSigint);
await Promise.all([flushStream(process.stdout), flushStream(process.stderr)]);
process.exitCode = exitCode;
