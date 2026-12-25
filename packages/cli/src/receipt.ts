import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { clientById, CLIENTS } from './clients.ts';
import { RECEIPT_RELATIVE_PATH, RECEIPT_VERSION, SKILL_NAME } from './constants.ts';
import { KNOWN_SERVER_NAMES } from './plan.ts';
import type { ClientId, Receipt, ReceiptEntry } from './types.ts';

export function receiptPath(cwd: string): string {
  return path.join(cwd, RECEIPT_RELATIVE_PATH);
}

const CLIENT_IDS = new Set<string>(CLIENTS.map((client) => client.id));

function expectedSkillPath(clientId: ClientId, cwd: string): string | null {
  const client = clientById(clientId);
  if (!client.skillRelativeDir) return null;
  return path.join(cwd, client.skillRelativeDir, SKILL_NAME, 'SKILL.md');
}

function expectedRoutingNotePath(clientId: ClientId, cwd: string): string | null {
  const client = clientById(clientId);
  if (!client.routingNote) return null;
  return path.join(cwd, client.routingNote.relativePath);
}

function isValidEntry(entry: unknown, cwd: string): entry is ReceiptEntry {
  if (typeof entry !== 'object' || entry === null) return false;
  const candidate = entry as Record<string, unknown>;
  if (typeof candidate.client !== 'string' || !CLIENT_IDS.has(candidate.client)) return false;
  const clientId = candidate.client as ClientId;
  const client = clientById(clientId);

  if (candidate.configPath !== undefined) {
    if (!client.mcp) return false;
    if (candidate.configPath !== path.join(cwd, client.mcp.configRelativePath)) return false;
  }
  if (typeof candidate.fileCreated !== 'boolean') return false;
  if (!Array.isArray(candidate.serverNamesAdded)) return false;
  if (!candidate.serverNamesAdded.every((name) => typeof name === 'string' && KNOWN_SERVER_NAMES.includes(name))) return false;

  if (candidate.skillPath !== undefined && candidate.skillPath !== expectedSkillPath(clientId, cwd)) return false;
  if (candidate.routingNotePath !== undefined) {
    if (candidate.routingNotePath !== expectedRoutingNotePath(clientId, cwd)) return false;
    if (typeof candidate.routingNoteFileCreated !== 'boolean') return false;
  }

  return true;
}

export function readReceipt(cwd: string): Receipt | null {
  const filePath = receiptPath(cwd);
  if (!existsSync(filePath)) return null;
  const raw = readFileSync(filePath, 'utf8');
  if (raw.trim().length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${filePath} could not be parsed; fix or remove it before running this tool`);
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`${filePath} is not a valid receipt`);
  }
  const candidate = parsed as Record<string, unknown>;
  if (candidate.version !== RECEIPT_VERSION || !Array.isArray(candidate.entries)) {
    throw new Error(`${filePath} is not a valid receipt (unexpected shape)`);
  }
  if (!candidate.entries.every((entry) => isValidEntry(entry, cwd))) {
    throw new Error(
      `${filePath} failed validation (an entry names an unknown client, an unexpected path, or an unrecognized server name); refusing to use it`
    );
  }
  return parsed as Receipt;
}

export function mergeReceiptEntries(existing: Receipt | null, newEntries: ReceiptEntry[]): Receipt {
  const byClient = new Map<string, ReceiptEntry>();
  for (const entry of existing?.entries ?? []) byClient.set(entry.client, entry);
  for (const entry of newEntries) {
    const prior = byClient.get(entry.client);
    const merged: ReceiptEntry = {
      client: entry.client,
      fileCreated: prior?.fileCreated ?? entry.fileCreated,
      serverNamesAdded: [...new Set([...(prior?.serverNamesAdded ?? []), ...entry.serverNamesAdded])],
    };
    const configPath = entry.configPath ?? prior?.configPath;
    if (configPath !== undefined) merged.configPath = configPath;
    const skillPath = entry.skillPath ?? prior?.skillPath;
    if (skillPath !== undefined) merged.skillPath = skillPath;
    const routingNotePath = entry.routingNotePath ?? prior?.routingNotePath;
    if (routingNotePath !== undefined) {
      merged.routingNotePath = routingNotePath;
      merged.routingNoteFileCreated = entry.routingNotePath !== undefined ? (entry.routingNoteFileCreated ?? false) : (prior?.routingNoteFileCreated ?? false);
    }
    byClient.set(entry.client, merged);
  }
  return {
    version: RECEIPT_VERSION,
    createdAtIso: new Date().toISOString(),
    entries: [...byClient.values()],
  };
}

export function writeReceipt(cwd: string, receipt: Receipt): void {
  const filePath = receiptPath(cwd);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
}

export function removeReceiptFile(cwd: string): void {
  const filePath = receiptPath(cwd);
  if (existsSync(filePath)) rmSync(filePath);
}
