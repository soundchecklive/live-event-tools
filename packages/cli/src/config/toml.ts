import { existsSync, readFileSync } from 'node:fs';
import { parse, stringify } from 'smol-toml';

import * as shared from './shared.ts';
import type { JsonObject } from './shared.ts';
import type { ServerChange, UndoOutcome } from '../types.ts';

const TABLE_KEY = 'mcp_servers';

export interface TomlConfigLoad {
  data: JsonObject;
  existed: boolean;
  raw: string;
}

export function readTomlConfig(filePath: string): TomlConfigLoad {
  if (!existsSync(filePath)) return { data: {}, existed: false, raw: '' };
  const raw = readFileSync(filePath, 'utf8');
  if (raw.trim().length === 0) return { data: {}, existed: true, raw };
  let parsed: unknown;
  try {
    parsed = parse(raw);
  } catch {
    throw new Error(`could not parse ${filePath} as TOML; fix or remove it before running this tool`);
  }
  return { data: parsed as JsonObject, existed: true, raw };
}

export function planServerAdditions(data: JsonObject, entries: Array<{ name: string; value: JsonObject }>): ServerChange[] {
  return shared.planAdditions(data, TABLE_KEY, entries);
}

function tableHeading(name: string): string {
  return `[${TABLE_KEY}.${name}]`;
}

function blockFor(name: string, value: JsonObject): string {
  return stringify({ [TABLE_KEY]: { [name]: value } } as Parameters<typeof stringify>[0]).trimEnd();
}

export function appendServerBlocks(raw: string, entries: Array<{ name: string; value: JsonObject }>): string {
  if (entries.length === 0) return raw;
  const blocks = entries.map(({ name, value }) => blockFor(name, value));
  const prefix = raw.length === 0 ? '' : raw.endsWith('\n') ? (raw.endsWith('\n\n') ? raw : `${raw}\n`) : `${raw}\n\n`;
  return `${prefix}${blocks.join('\n\n')}\n`;
}

export function removeServerBlockIfMatches(
  raw: string,
  name: string,
  expected: JsonObject
): { raw: string; outcome: UndoOutcome } {
  const heading = tableHeading(name);
  if (!raw.includes(heading)) return { raw, outcome: 'already-absent' };
  const block = blockFor(name, expected);
  const withLeadingBlank = `\n\n${block}\n`;
  const withOneBlank = `\n${block}\n`;
  const bare = `${block}\n`;
  for (const needle of [withLeadingBlank, withOneBlank, bare]) {
    const index = raw.indexOf(needle);
    if (index !== -1) {
      const next = `${raw.slice(0, index)}${needle === withLeadingBlank ? '\n' : ''}${raw.slice(index + needle.length)}`;
      return { raw: next, outcome: 'removed' };
    }
  }
  return { raw, outcome: 'preserved-modified' };
}

export function isEmptyConfig(raw: string): boolean {
  return raw.trim().length === 0;
}
