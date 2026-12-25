import { existsSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { clientById } from './clients.ts';
import * as jsonConfig from './config/json.ts';
import * as markdownBlock from './config/markdownBlock.ts';
import { SKILL_NAME } from './constants.ts';
import * as tomlConfig from './config/toml.ts';
import { expectedValueFor } from './plan.ts';
import { readReceipt, removeReceiptFile } from './receipt.ts';
import { buildCursorRuleFile, buildRoutingNoteBlock, buildSkillMarkdown } from './skill.ts';
import type { ClientId, ReceiptEntry, UndoArtifactResult, UndoClientResult, UndoOutcome, UndoServerResult } from './types.ts';

function cleanupBoundary(fullPath: string, relativeFromCwd: string): string {
  const segments = relativeFromCwd.split(path.sep).length;
  let dir = path.dirname(fullPath);
  for (let i = 0; i < segments - 2; i += 1) dir = path.dirname(dir);
  return dir;
}

function removeEmptyDirsUpTo(leafDir: string, boundaryDir: string): void {
  let dir = leafDir;
  while (dir !== boundaryDir && dir.startsWith(`${boundaryDir}${path.sep}`)) {
    try {
      rmdirSync(dir);
    } catch {
      return;
    }
    dir = path.dirname(dir);
  }
}

function undoJson(entry: { configPath: string; fileCreated: boolean; serverNamesAdded: string[] }, clientId: ClientId) {
  const { data: loaded, existed } = jsonConfig.readJsonConfig(entry.configPath);
  let data = loaded;
  const servers: UndoServerResult[] = [];
  let anyRemoved = false;
  for (const serverName of entry.serverNamesAdded) {
    const expected = expectedValueFor(clientId, serverName);
    if (expected === null) continue;
    const result = jsonConfig.removeServerIfMatches(data, serverName, expected);
    data = result.data;
    if (result.outcome === 'removed') anyRemoved = true;
    servers.push({ serverName, outcome: result.outcome });
  }
  let fileDeleted = false;
  if (anyRemoved) {
    if (existed && entry.fileCreated && jsonConfig.isEmptyConfig(data)) {
      if (existsSync(entry.configPath)) rmSync(entry.configPath);
      fileDeleted = true;
    } else {
      writeFileSync(entry.configPath, jsonConfig.serializeJsonConfig(data), 'utf8');
    }
  }
  return { servers, fileDeleted };
}

function undoToml(entry: { configPath: string; fileCreated: boolean; serverNamesAdded: string[] }, clientId: ClientId) {
  const { raw: loadedRaw, existed } = tomlConfig.readTomlConfig(entry.configPath);
  let raw = loadedRaw;
  const servers: UndoServerResult[] = [];
  let anyRemoved = false;
  for (const serverName of entry.serverNamesAdded) {
    const expected = expectedValueFor(clientId, serverName);
    if (expected === null) continue;
    const result: { raw: string; outcome: UndoOutcome } = tomlConfig.removeServerBlockIfMatches(raw, serverName, expected);
    raw = result.raw;
    if (result.outcome === 'removed') anyRemoved = true;
    servers.push({ serverName, outcome: result.outcome });
  }
  let fileDeleted = false;
  if (anyRemoved) {
    if (existed && entry.fileCreated && tomlConfig.isEmptyConfig(raw)) {
      if (existsSync(entry.configPath)) rmSync(entry.configPath);
      fileDeleted = true;
    } else {
      writeFileSync(entry.configPath, raw, 'utf8');
    }
  }
  return { servers, fileDeleted };
}

function undoSkillArtifact(skillPath: string, clientId: ClientId): UndoArtifactResult {
  if (!existsSync(skillPath)) return { kind: 'skill', path: skillPath, outcome: 'already-absent' };
  const current = readFileSync(skillPath, 'utf8');
  if (current !== buildSkillMarkdown()) return { kind: 'skill', path: skillPath, outcome: 'preserved-modified' };
  rmSync(skillPath);
  const client = clientById(clientId);
  if (client.skillRelativeDir) {
    const relativeFromCwd = path.join(client.skillRelativeDir, SKILL_NAME, 'SKILL.md');
    removeEmptyDirsUpTo(path.dirname(skillPath), cleanupBoundary(skillPath, relativeFromCwd));
  }
  return { kind: 'skill', path: skillPath, outcome: 'removed' };
}

function undoRoutingNoteArtifact(entry: ReceiptEntry, clientId: ClientId): UndoArtifactResult {
  const routingNotePath = entry.routingNotePath as string;
  const client = clientById(clientId);
  if (!client.routingNote) return { kind: 'routing-note', path: routingNotePath, outcome: 'already-absent' };

  if (client.routingNote.kind === 'dedicated-file') {
    if (!existsSync(routingNotePath)) return { kind: 'routing-note', path: routingNotePath, outcome: 'already-absent' };
    const current = readFileSync(routingNotePath, 'utf8');
    if (current !== buildCursorRuleFile()) return { kind: 'routing-note', path: routingNotePath, outcome: 'preserved-modified' };
    rmSync(routingNotePath);
    removeEmptyDirsUpTo(path.dirname(routingNotePath), cleanupBoundary(routingNotePath, client.routingNote.relativePath));
    return { kind: 'routing-note', path: routingNotePath, outcome: 'removed' };
  }

  const { raw, existed } = markdownBlock.readMarkdownFile(routingNotePath);
  if (!existed) return { kind: 'routing-note', path: routingNotePath, outcome: 'already-absent' };
  const result = markdownBlock.removeBlockIfMatches(raw, buildRoutingNoteBlock());
  if (result.outcome !== 'removed') return { kind: 'routing-note', path: routingNotePath, outcome: result.outcome };
  if (entry.routingNoteFileCreated && markdownBlock.isEmptyMarkdown(result.raw)) {
    rmSync(routingNotePath);
  } else {
    writeFileSync(routingNotePath, result.raw, 'utf8');
  }
  return { kind: 'routing-note', path: routingNotePath, outcome: 'removed' };
}

function undoEntry(entry: ReceiptEntry): UndoClientResult {
  const client = clientById(entry.client);
  let servers: UndoServerResult[] = [];
  let fileDeleted = false;

  if (entry.configPath !== undefined && client.mcp) {
    const mcpEntry = { configPath: entry.configPath, fileCreated: entry.fileCreated, serverNamesAdded: entry.serverNamesAdded };
    const outcome = client.mcp.format === 'json' ? undoJson(mcpEntry, entry.client) : undoToml(mcpEntry, entry.client);
    servers = outcome.servers;
    fileDeleted = outcome.fileDeleted;
  }

  const artifacts: UndoArtifactResult[] = [];
  if (entry.skillPath !== undefined) artifacts.push(undoSkillArtifact(entry.skillPath, entry.client));
  if (entry.routingNotePath !== undefined) artifacts.push(undoRoutingNoteArtifact(entry, entry.client));

  return { client: entry.client, configPath: entry.configPath ?? null, servers, fileDeleted, artifacts };
}

export function undoEntries(entries: ReceiptEntry[]): UndoClientResult[] {
  return entries.map(undoEntry);
}

export function performUndo(cwd: string): UndoClientResult[] {
  const receipt = readReceipt(cwd);
  if (receipt === null) return [];
  const results = undoEntries(receipt.entries);
  removeReceiptFile(cwd);
  return results;
}
