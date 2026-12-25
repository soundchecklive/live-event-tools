#!/usr/bin/env node
import os from 'node:os';

import { run } from '../src/cli.ts';

const controller = new AbortController();
process.once('SIGINT', () => controller.abort());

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
process.exit(exitCode);
