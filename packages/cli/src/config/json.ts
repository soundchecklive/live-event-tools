import { existsSync, readFileSync } from 'node:fs';

import * as shared from './shared.ts';
import type { JsonObject } from './shared.ts';
import type { ServerChange, UndoOutcome } from '../types.ts';

export type { JsonObject };

const TABLE_KEY = 'mcpServers';

export interface JsonConfigLoad {
  data: JsonObject;
  existed: boolean;
}

export function readJsonConfig(filePath: string): JsonConfigLoad {
  if (!existsSync(filePath)) return { data: {}, existed: false };
  const raw = readFileSync(filePath, 'utf8');
  if (raw.trim().length === 0) return { data: {}, existed: true };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`could not parse ${filePath} as JSON; fix or remove it before running this tool`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${filePath} does not contain a JSON object`);
  }
  return { data: parsed as JsonObject, existed: true };
}

export function serializeJsonConfig(data: JsonObject): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

export function planServerAdditions(data: JsonObject, entries: Array<{ name: string; value: JsonObject }>): ServerChange[] {
  return shared.planAdditions(data, TABLE_KEY, entries);
}

export function applyServerAdditions(data: JsonObject, entries: Array<{ name: string; value: JsonObject }>): JsonObject {
  return shared.applyAdditions(data, TABLE_KEY, entries);
}

export function removeServerIfMatches(
  data: JsonObject,
  serverName: string,
  expected: JsonObject
): { data: JsonObject; outcome: UndoOutcome } {
  return shared.removeIfMatches(data, TABLE_KEY, serverName, expected);
}

export function isEmptyConfig(data: JsonObject): boolean {
  return shared.isEmptyObject(data);
}
