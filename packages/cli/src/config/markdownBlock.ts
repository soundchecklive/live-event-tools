import { existsSync, readFileSync } from 'node:fs';

import type { ChangeAction, UndoOutcome } from '../types.ts';

const START = '<!-- soundchecklive:start -->';
const END = '<!-- soundchecklive:end -->';

export function readMarkdownFile(filePath: string): { raw: string; existed: boolean } {
  if (!existsSync(filePath)) return { raw: '', existed: false };
  return { raw: readFileSync(filePath, 'utf8'), existed: true };
}

function countOccurrences(raw: string, needle: string): number {
  let count = 0;
  let index = raw.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = raw.indexOf(needle, index + needle.length);
  }
  return count;
}

type BlockState =
  | { kind: 'absent' }
  | { kind: 'malformed' }
  | { kind: 'present'; content: string; startIndex: number; afterEndIndex: number };

function findBlock(raw: string): BlockState {
  const startCount = countOccurrences(raw, START);
  const endCount = countOccurrences(raw, END);
  if (startCount === 0 && endCount === 0) return { kind: 'absent' };
  if (startCount !== 1 || endCount !== 1) return { kind: 'malformed' };
  const startIndex = raw.indexOf(START);
  const endMarkerIndex = raw.indexOf(END, startIndex);
  if (endMarkerIndex === -1) return { kind: 'malformed' };
  return {
    kind: 'present',
    content: raw.slice(startIndex + START.length, endMarkerIndex),
    startIndex,
    afterEndIndex: endMarkerIndex + END.length,
  };
}

function normalize(content: string): string {
  return content.replace(/\r\n/g, '\n').trim();
}

function detectLineEnding(raw: string): '\r\n' | '\n' {
  return raw.includes('\r\n') ? '\r\n' : '\n';
}

export function planBlock(raw: string, expected: string): ChangeAction {
  const state = findBlock(raw);
  if (state.kind === 'absent') return 'add';
  if (state.kind === 'malformed') return 'conflict';
  return normalize(state.content) === normalize(expected) ? 'unchanged' : 'conflict';
}

export function applyBlock(raw: string, expected: string): string {
  if (findBlock(raw).kind !== 'absent') return raw;
  const nl = detectLineEnding(raw);
  const block = `${START}${nl}${normalize(expected)}${nl}${END}`;
  if (raw.length === 0) return `${block}${nl}`;
  return `${raw}${nl}${block}${nl}`;
}

export function removeBlockIfMatches(raw: string, expected: string): { raw: string; outcome: UndoOutcome } {
  const state = findBlock(raw);
  if (state.kind === 'absent') return { raw, outcome: 'already-absent' };
  if (state.kind === 'malformed') return { raw, outcome: 'preserved-modified' };
  if (normalize(state.content) !== normalize(expected)) return { raw, outcome: 'preserved-modified' };

  const nl = detectLineEnding(raw);
  let prefix = raw.slice(0, state.startIndex);
  if (prefix.endsWith(nl)) prefix = prefix.slice(0, -nl.length);
  let suffix = raw.slice(state.afterEndIndex);
  if (suffix.startsWith(nl)) suffix = suffix.slice(nl.length);
  return { raw: prefix + suffix, outcome: 'removed' };
}

export function isEmptyMarkdown(raw: string): boolean {
  return raw.length === 0;
}
