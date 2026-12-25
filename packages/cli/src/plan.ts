import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { clientById, jsonServerEntry } from './clients.ts';
import * as jsonConfig from './config/json.ts';
import type { JsonObject } from './config/json.ts';
import * as markdownBlock from './config/markdownBlock.ts';
import * as tomlConfig from './config/toml.ts';
import {
  MEMBER_MCP_URL,
  MEMBER_SERVER_NAME,
  PUBLIC_MCP_URL,
  PUBLIC_SERVER_NAME,
  SKILL_INSTALL_COMMAND,
  SKILL_NAME,
} from './constants.ts';
import { buildCursorRuleFile, buildRoutingNoteBlock, buildSkillMarkdown } from './skill.ts';
import type {
  ApplyResult,
  ArtifactApplyResult,
  ChangeAction,
  ClientDefinition,
  ClientId,
  ClientPlan,
  FileArtifactChange,
  Plan,
  ReceiptEntry,
  ServerChange,
} from './types.ts';

const SERVER_URLS: Record<string, string> = {
  [MEMBER_SERVER_NAME]: MEMBER_MCP_URL,
  [PUBLIC_SERVER_NAME]: PUBLIC_MCP_URL,
};

export const KNOWN_SERVER_NAMES = Object.keys(SERVER_URLS);

export function expectedValueFor(clientId: ClientId, serverName: string): JsonObject | null {
  const url = SERVER_URLS[serverName];
  if (url === undefined) return null;
  return jsonServerEntry(clientId, url);
}

function entriesFor(clientId: ClientId, includePublic: boolean) {
  const names = includePublic ? [MEMBER_SERVER_NAME, PUBLIC_SERVER_NAME] : [MEMBER_SERVER_NAME];
  return names.map((name) => {
    const value = expectedValueFor(clientId, name);
    if (value === null) throw new Error(`no URL registered for server "${name}"`);
    return { name, value };
  });
}

function readStructured(mcp: NonNullable<ClientDefinition['mcp']>, configPath: string): { data: JsonObject; existed: boolean; raw?: string } {
  return mcp.format === 'json' ? jsonConfig.readJsonConfig(configPath) : tomlConfig.readTomlConfig(configPath);
}

function planFor(mcp: NonNullable<ClientDefinition['mcp']>, data: JsonObject, entries: Array<{ name: string; value: JsonObject }>): ServerChange[] {
  return mcp.format === 'json' ? jsonConfig.planServerAdditions(data, entries) : tomlConfig.planServerAdditions(data, entries);
}

function changesEqual(a: { action: ChangeAction }[], b: { action: ChangeAction }[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((change, index) => change.action === b[index]?.action);
}

function skillArtifactPath(client: ClientDefinition, cwd: string): string | null {
  if (!client.skillRelativeDir) return null;
  return path.join(cwd, client.skillRelativeDir, SKILL_NAME, 'SKILL.md');
}

function wholeFileAction(filePath: string, expected: string): ChangeAction {
  if (!existsSync(filePath)) return 'add';
  const current = readFileSync(filePath, 'utf8');
  return current === expected ? 'unchanged' : 'conflict';
}

function planSkillArtifact(client: ClientDefinition, cwd: string): FileArtifactChange | null {
  const filePath = skillArtifactPath(client, cwd);
  if (filePath === null) return null;
  return { kind: 'skill', path: filePath, action: wholeFileAction(filePath, buildSkillMarkdown()) };
}

function planRoutingNoteArtifact(client: ClientDefinition, cwd: string): FileArtifactChange | null {
  if (!client.routingNote) return null;
  const filePath = path.join(cwd, client.routingNote.relativePath);
  if (client.routingNote.kind === 'dedicated-file') {
    return { kind: 'routing-note', path: filePath, action: wholeFileAction(filePath, buildCursorRuleFile()) };
  }
  const { raw } = markdownBlock.readMarkdownFile(filePath);
  return { kind: 'routing-note', path: filePath, action: markdownBlock.planBlock(raw, buildRoutingNoteBlock()) };
}

function planArtifacts(client: ClientDefinition, cwd: string): FileArtifactChange[] {
  return [planSkillArtifact(client, cwd), planRoutingNoteArtifact(client, cwd)].filter(
    (artifact): artifact is FileArtifactChange => artifact !== null
  );
}

export function buildPlan(clientIds: ClientId[], cwd: string, includePublic: boolean): Plan {
  const clientPlans: ClientPlan[] = clientIds.map((id) => {
    const client = clientById(id);
    if (!client.mcp) {
      return { client, configPath: null, fileExistsBefore: false, changes: [], artifacts: planArtifacts(client, cwd) };
    }
    const configPath = path.join(cwd, client.mcp.configRelativePath);
    const entries = entriesFor(id, includePublic);
    const { data, existed } = readStructured(client.mcp, configPath);
    return {
      client,
      configPath,
      fileExistsBefore: existed,
      changes: planFor(client.mcp, data, entries),
      artifacts: planArtifacts(client, cwd),
    };
  });
  return { cwd, clientPlans, includePublic, skillCommand: SKILL_INSTALL_COMMAND };
}

function writeJson(configPath: string, fresh: { data: JsonObject }, toAddEntries: Array<{ name: string; value: JsonObject }>): void {
  const next = jsonConfig.applyServerAdditions(fresh.data, toAddEntries);
  mkdirSync(path.dirname(configPath), { recursive: true });
  writeFileSync(configPath, jsonConfig.serializeJsonConfig(next), 'utf8');
}

function writeToml(configPath: string, rawBefore: string, toAddEntries: Array<{ name: string; value: JsonObject }>): void {
  const next = tomlConfig.appendServerBlocks(rawBefore, toAddEntries);
  mkdirSync(path.dirname(configPath), { recursive: true });
  writeFileSync(configPath, next, 'utf8');
}

function applyMcp(clientPlan: ClientPlan, includePublic: boolean): { result: Omit<ApplyResult, 'artifacts'>; receiptFields: Pick<ReceiptEntry, 'configPath' | 'fileCreated' | 'serverNamesAdded'> | null } {
  if (!clientPlan.client.mcp) {
    return { result: { client: clientPlan.client.id, configPath: null, outcome: 'no-op', conflictingServerNames: [] }, receiptFields: null };
  }
  const configPath = clientPlan.configPath as string;
  const entries = entriesFor(clientPlan.client.id, includePublic);
  const fresh = readStructured(clientPlan.client.mcp, configPath);
  const freshChanges = planFor(clientPlan.client.mcp, fresh.data, entries);

  if (!changesEqual(clientPlan.changes, freshChanges)) {
    return {
      result: {
        client: clientPlan.client.id,
        configPath,
        outcome: 'stale-skipped',
        conflictingServerNames: freshChanges.filter((c) => c.action === 'conflict').map((c) => c.serverName),
      },
      receiptFields: null,
    };
  }

  const toAdd = freshChanges.filter((c) => c.action === 'add');
  const conflicting = freshChanges.filter((c) => c.action === 'conflict').map((c) => c.serverName);

  if (toAdd.length === 0) {
    return {
      result: {
        client: clientPlan.client.id,
        configPath,
        outcome: conflicting.length > 0 ? 'conflict-skipped' : 'no-op',
        conflictingServerNames: conflicting,
      },
      receiptFields: null,
    };
  }

  const addEntries = entries.filter((entry) => toAdd.some((c) => c.serverName === entry.name));
  const fileExistedBefore = existsSync(configPath);

  if (clientPlan.client.mcp.format === 'json') {
    writeJson(configPath, fresh, addEntries);
  } else {
    writeToml(configPath, fresh.raw ?? '', addEntries);
  }

  return {
    result: { client: clientPlan.client.id, configPath, outcome: 'wrote', conflictingServerNames: conflicting },
    receiptFields: { configPath, fileCreated: !fileExistedBefore, serverNamesAdded: toAdd.map((c) => c.serverName) },
  };
}

function applySkillArtifact(client: ClientDefinition, cwd: string): { result: ArtifactApplyResult; written: boolean } {
  const filePath = skillArtifactPath(client, cwd);
  if (filePath === null) throw new Error('planSkillArtifact produced a change with no skill directory configured');
  const freshAction = wholeFileAction(filePath, buildSkillMarkdown());
  if (freshAction === 'unchanged') return { result: { kind: 'skill', path: filePath, outcome: 'no-op' }, written: false };
  if (freshAction === 'conflict') return { result: { kind: 'skill', path: filePath, outcome: 'conflict-skipped' }, written: false };
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, buildSkillMarkdown(), 'utf8');
  return { result: { kind: 'skill', path: filePath, outcome: 'wrote' }, written: true };
}

function applyRoutingNoteArtifact(
  client: ClientDefinition,
  cwd: string
): { result: ArtifactApplyResult; written: boolean; fileCreated: boolean } {
  if (!client.routingNote) throw new Error('planRoutingNoteArtifact produced a change with no routing note configured');
  const filePath = path.join(cwd, client.routingNote.relativePath);

  if (client.routingNote.kind === 'dedicated-file') {
    const expected = buildCursorRuleFile();
    const freshAction = wholeFileAction(filePath, expected);
    if (freshAction === 'unchanged') return { result: { kind: 'routing-note', path: filePath, outcome: 'no-op' }, written: false, fileCreated: false };
    if (freshAction === 'conflict') return { result: { kind: 'routing-note', path: filePath, outcome: 'conflict-skipped' }, written: false, fileCreated: false };
    const fileCreated = !existsSync(filePath);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, expected, 'utf8');
    return { result: { kind: 'routing-note', path: filePath, outcome: 'wrote' }, written: true, fileCreated };
  }

  const { raw, existed } = markdownBlock.readMarkdownFile(filePath);
  const expected = buildRoutingNoteBlock();
  const freshAction = markdownBlock.planBlock(raw, expected);
  if (freshAction === 'unchanged') return { result: { kind: 'routing-note', path: filePath, outcome: 'no-op' }, written: false, fileCreated: false };
  if (freshAction === 'conflict') return { result: { kind: 'routing-note', path: filePath, outcome: 'conflict-skipped' }, written: false, fileCreated: false };
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, markdownBlock.applyBlock(raw, expected), 'utf8');
  return { result: { kind: 'routing-note', path: filePath, outcome: 'wrote' }, written: true, fileCreated: !existed };
}

export function applyPlan(plan: Plan): { results: ApplyResult[]; receiptEntries: ReceiptEntry[] } {
  const results: ApplyResult[] = [];
  const receiptEntries: ReceiptEntry[] = [];

  for (const clientPlan of plan.clientPlans) {
    const { result: mcpResult, receiptFields } = applyMcp(clientPlan, plan.includePublic);
    const artifactResults: ArtifactApplyResult[] = [];
    let skillPath: string | undefined;
    let routingNotePath: string | undefined;
    let routingNoteFileCreated: boolean | undefined;

    for (const artifact of clientPlan.artifacts) {
      if (artifact.kind === 'skill') {
        const { result, written } = applySkillArtifact(clientPlan.client, plan.cwd);
        artifactResults.push(result);
        if (written) skillPath = result.path;
      } else {
        const { result, written, fileCreated } = applyRoutingNoteArtifact(clientPlan.client, plan.cwd);
        artifactResults.push(result);
        if (written) {
          routingNotePath = result.path;
          routingNoteFileCreated = fileCreated;
        }
      }
    }

    results.push({ ...mcpResult, artifacts: artifactResults });

    if (receiptFields !== null || skillPath !== undefined || routingNotePath !== undefined) {
      receiptEntries.push({
        client: clientPlan.client.id,
        ...(receiptFields ?? { fileCreated: false, serverNamesAdded: [] }),
        ...(skillPath !== undefined ? { skillPath } : {}),
        ...(routingNotePath !== undefined ? { routingNotePath, routingNoteFileCreated: routingNoteFileCreated ?? false } : {}),
      });
    }
  }

  return { results, receiptEntries };
}
