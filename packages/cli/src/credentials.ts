import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { API_KEY_ENV_VAR, API_URL_ENV_VAR, CREDENTIALS_RELATIVE_PATH } from './constants.ts';

export function defaultCredentialsPath(homeDir: string): string {
  return path.join(homeDir, CREDENTIALS_RELATIVE_PATH);
}

export class UnsafeCredentialsPathError extends Error {}

function isSymlink(targetPath: string): boolean {
  try {
    return lstatSync(targetPath).isSymbolicLink();
  } catch {
    return false;
  }
}

function findSymlinkAnywhereInPath(filePath: string): string | null {
  let current = filePath;
  for (;;) {
    if (isSymlink(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function nearestExistingAncestorDir(targetPath: string): string {
  let dir = path.dirname(targetPath);
  for (;;) {
    if (existsSync(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return dir;
    dir = parent;
  }
}

function findRepoRootFromFilesystemOnly(startDir: string): string | null {
  let dir = startDir;
  for (;;) {
    if (existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function assertNotGitTrackedFailingClosedOnGitError(filePath: string): void {
  const existingAncestor = nearestExistingAncestorDir(filePath);
  const repoRoot = findRepoRootFromFilesystemOnly(existingAncestor);
  if (repoRoot === null) return;
  const relativePath = path.relative(repoRoot, filePath);
  const result = spawnSync('git', ['-C', repoRoot, 'ls-files', '--error-unmatch', '--', relativePath], {
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  if (result.error) {
    throw new UnsafeCredentialsPathError(
      `refusing to write ${filePath}: it is inside a git repository (${repoRoot}) but git could not be run to check whether it is tracked (${result.error.message})`
    );
  }
  if (result.status === 0) {
    throw new UnsafeCredentialsPathError(`refusing to write into a file tracked by git: ${filePath}`);
  }
}

export function assertSafeCredentialsTarget(filePath: string): void {
  const symlink = findSymlinkAnywhereInPath(filePath);
  if (symlink !== null) {
    throw new UnsafeCredentialsPathError(`refusing to write through a symlink: ${symlink}`);
  }
  assertNotGitTrackedFailingClosedOnGitError(filePath);
}

function isErrnoException(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function randomSuffix(): string {
  return randomBytes(12).toString('hex');
}

const MAX_TMP_ATTEMPTS = 8;

export function atomicWriteFileSync(filePath: string, content: string, mode: number, makeSuffix: () => string = randomSuffix): void {
  const dir = path.dirname(filePath);
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_TMP_ATTEMPTS; attempt += 1) {
    const tmpPath = path.join(dir, `.${path.basename(filePath)}.${makeSuffix()}.tmp`);
    try {
      writeFileSync(tmpPath, content, { mode, flag: 'wx' });
    } catch (error) {
      if (isErrnoException(error) && error.code === 'EEXIST') {
        lastError = error;
        continue;
      }
      throw error;
    }
    try {
      chmodSync(tmpPath, mode);
      renameSync(tmpPath, filePath);
      return;
    } catch (error) {
      try {
        rmSync(tmpPath, { force: true });
      } catch {}
      throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`could not create a temporary file next to ${filePath}`);
}

export interface SaveCredentialsInput {
  apiKey: string;
  apiUrl: string;
}

type CredentialsRecord = Record<string, unknown>;

function readExistingCredentialsJson(filePath: string): CredentialsRecord {
  if (!existsSync(filePath)) return {};
  const raw = readFileSync(filePath, 'utf8');
  if (raw.trim().length === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${filePath} could not be parsed as JSON; fix or remove it, then run "login" again`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${filePath} does not contain a JSON object; fix or remove it, then run "login" again`);
  }
  return parsed as CredentialsRecord;
}

export function saveCredentialsJson(filePath: string, input: SaveCredentialsInput): void {
  assertSafeCredentialsTarget(filePath);
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {}
  const existing = readExistingCredentialsJson(filePath);
  const merged: CredentialsRecord = {
    ...existing,
    [API_KEY_ENV_VAR]: input.apiKey,
    [API_URL_ENV_VAR]: input.apiUrl,
  };
  atomicWriteFileSync(filePath, `${JSON.stringify(merged, null, 2)}\n`, 0o600);
}

const DOTENV_LINE = /^(\s*)(export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;
const SAFE_UNQUOTED_VALUE = /^[A-Za-z0-9_\-.:/]*$/;
// eslint-disable-next-line no-control-regex
const FORBIDDEN_VALUE_CHARS = /[\u0000-\u001f\u007f]/;

function formatDotenvValue(value: string): string {
  if (FORBIDDEN_VALUE_CHARS.test(value)) {
    throw new Error('refusing to write a credentials value containing a newline or control character');
  }
  if (SAFE_UNQUOTED_VALUE.test(value)) return value;
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

interface SplitLines {
  lines: string[];
  eol: '\r\n' | '\n';
}

function splitLines(content: string): SplitLines {
  const eol: '\r\n' | '\n' = content.includes('\r\n') ? '\r\n' : '\n';
  const normalized = content.replace(/\r\n/g, '\n');
  if (normalized.length === 0) return { lines: [], eol };
  const hadTrailingNewline = normalized.endsWith('\n');
  const body = hadTrailingNewline ? normalized.slice(0, -1) : normalized;
  return { lines: body.split('\n'), eol };
}

export function mergeDotenv(existingContent: string, updates: Record<string, string>): string {
  const formatted = new Map(Object.entries(updates).map(([key, value]) => [key, formatDotenvValue(value)]));
  const { lines, eol } = splitLines(existingContent);

  const lastIndexForKey = new Map<string, number>();
  lines.forEach((line, index) => {
    const key = DOTENV_LINE.exec(line)?.[3];
    if (key !== undefined && formatted.has(key)) lastIndexForKey.set(key, index);
  });

  const outLines: string[] = [];
  lines.forEach((line, index) => {
    const match = DOTENV_LINE.exec(line);
    const key = match?.[3];
    if (!match || key === undefined || !formatted.has(key)) {
      outLines.push(line);
      return;
    }
    if (index !== lastIndexForKey.get(key)) return;
    outLines.push(`${match[1] ?? ''}${match[2] ?? ''}${key}=${formatted.get(key)}`);
  });

  for (const [key, value] of formatted) {
    if (!lastIndexForKey.has(key)) outLines.push(`${key}=${value}`);
  }
  return outLines.length === 0 ? '' : `${outLines.join(eol)}${eol}`;
}

export function saveCredentialsEnvFile(filePath: string, input: SaveCredentialsInput): void {
  assertSafeCredentialsTarget(filePath);
  const dir = path.dirname(filePath);
  if (!existsSync(dir)) {
    throw new Error(`${dir} does not exist; create it first or choose a different --env-file path`);
  }
  const existingContent = existsSync(filePath) ? readFileSync(filePath, 'utf8') : '';
  const merged = mergeDotenv(existingContent, {
    [API_KEY_ENV_VAR]: input.apiKey,
    [API_URL_ENV_VAR]: input.apiUrl,
  });
  atomicWriteFileSync(filePath, merged, 0o600);
}

export interface LoadedCredentials {
  apiKey?: string | undefined;
  apiUrl?: string | undefined;
  source: 'env' | 'file' | 'none';
  credentialsPath: string;
}

export interface LoadCredentialsInput {
  homeDir: string;
  env?: NodeJS.ProcessEnv | undefined;
}

function readOptionalTrimmedString(record: CredentialsRecord, key: string): string | undefined {
  const value = record[key];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function loadCredentials(input: LoadCredentialsInput): LoadedCredentials {
  const credentialsPath = defaultCredentialsPath(input.homeDir);
  let fileApiKey: string | undefined;
  let fileApiUrl: string | undefined;
  if (existsSync(credentialsPath) || isSymlink(credentialsPath)) {
    const symlink = findSymlinkAnywhereInPath(credentialsPath);
    if (symlink !== null) {
      throw new UnsafeCredentialsPathError(`refusing to read credentials through a symlink: ${symlink}`);
    }
    const existing = readExistingCredentialsJson(credentialsPath);
    fileApiKey = readOptionalTrimmedString(existing, API_KEY_ENV_VAR);
    fileApiUrl = readOptionalTrimmedString(existing, API_URL_ENV_VAR);
  }
  const envKeyRaw = input.env?.[API_KEY_ENV_VAR];
  const envKey = typeof envKeyRaw === 'string' && envKeyRaw.trim().length > 0 ? envKeyRaw.trim() : undefined;
  if (envKey !== undefined) {
    return {
      apiKey: envKey,
      ...(fileApiUrl !== undefined ? { apiUrl: fileApiUrl } : {}),
      source: 'env',
      credentialsPath,
    };
  }
  if (fileApiKey !== undefined) {
    return {
      apiKey: fileApiKey,
      ...(fileApiUrl !== undefined ? { apiUrl: fileApiUrl } : {}),
      source: 'file',
      credentialsPath,
    };
  }
  return {
    ...(fileApiUrl !== undefined ? { apiUrl: fileApiUrl } : {}),
    source: 'none',
    credentialsPath,
  };
}

export interface ClearCredentialsResult {
  removed: boolean;
  path: string;
}

export function clearStoredCredentials(filePath: string): ClearCredentialsResult {
  assertSafeCredentialsTarget(filePath);
  if (!existsSync(filePath)) {
    return { removed: false, path: filePath };
  }
  const existing = readExistingCredentialsJson(filePath);
  const hasApiKey = Object.prototype.hasOwnProperty.call(existing, API_KEY_ENV_VAR);
  const hasApiUrl = Object.prototype.hasOwnProperty.call(existing, API_URL_ENV_VAR);
  if (!hasApiKey && !hasApiUrl) {
    return { removed: false, path: filePath };
  }
  const remaining: CredentialsRecord = { ...existing };
  delete remaining[API_KEY_ENV_VAR];
  delete remaining[API_URL_ENV_VAR];
  if (Object.keys(remaining).length === 0) {
    rmSync(filePath, { force: true });
  } else {
    atomicWriteFileSync(filePath, `${JSON.stringify(remaining, null, 2)}\n`, 0o600);
  }
  return { removed: true, path: filePath };
}
