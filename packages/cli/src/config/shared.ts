import type { ServerChange, UndoOutcome } from '../types.ts';

export type JsonObject = Record<string, unknown>;

export function getTable(data: JsonObject, key: string): JsonObject {
  const table = data[key];
  if (table === undefined) return {};
  if (typeof table !== 'object' || table === null || Array.isArray(table)) {
    throw new Error(`${key} is not an object`);
  }
  return table as JsonObject;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function setTable(data: JsonObject, tableKey: string, table: JsonObject): JsonObject {
  const next: JsonObject = { ...data };
  if (Object.keys(table).length > 0) next[tableKey] = table;
  else delete next[tableKey];
  return next;
}

export function planAdditions(
  data: JsonObject,
  tableKey: string,
  entries: Array<{ name: string; value: JsonObject }>
): ServerChange[] {
  const table = getTable(data, tableKey);
  return entries.map(({ name, value }) => {
    const current = table[name];
    if (current === undefined) {
      return { serverName: name, action: 'add', expected: value, currentPresent: false };
    }
    if (sameValue(current, value)) {
      return { serverName: name, action: 'unchanged', expected: value, currentPresent: true };
    }
    return { serverName: name, action: 'conflict', expected: value, currentPresent: true };
  });
}

export function applyAdditions(
  data: JsonObject,
  tableKey: string,
  entries: Array<{ name: string; value: JsonObject }>
): JsonObject {
  const table = { ...getTable(data, tableKey) };
  for (const { name, value } of entries) {
    if (table[name] !== undefined) {
      throw new Error(`refusing to overwrite an existing "${name}" entry`);
    }
    table[name] = value;
  }
  return setTable(data, tableKey, table);
}

export function removeIfMatches(
  data: JsonObject,
  tableKey: string,
  serverName: string,
  expected: JsonObject
): { data: JsonObject; outcome: UndoOutcome } {
  const table = { ...getTable(data, tableKey) };
  const current = table[serverName];
  if (current === undefined) return { data, outcome: 'already-absent' };
  if (!sameValue(current, expected)) return { data, outcome: 'preserved-modified' };
  delete table[serverName];
  return { data: setTable(data, tableKey, table), outcome: 'removed' };
}

export function isEmptyObject(data: JsonObject): boolean {
  return Object.keys(data).length === 0;
}
