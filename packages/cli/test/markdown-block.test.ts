import test from 'node:test';
import assert from 'node:assert/strict';

import { applyBlock, isEmptyMarkdown, planBlock, readMarkdownFile, removeBlockIfMatches } from '../src/config/markdownBlock.ts';

const EXPECTED = 'Soundcheck note body';

test('planBlock reports "add" when the file has no block yet', () => {
  assert.equal(planBlock('', EXPECTED), 'add');
  assert.equal(planBlock('# My AGENTS.md\n\nSome existing rules.\n', EXPECTED), 'add');
});

test('applyBlock appends the block and preserves existing content', () => {
  const before = '# My AGENTS.md\n\nSome existing rules.\n';
  const after = applyBlock(before, EXPECTED);
  assert.ok(after.startsWith(before));
  assert.ok(after.includes(EXPECTED));
  assert.equal(planBlock(after, EXPECTED), 'unchanged');
});

test('applyBlock on an empty file just writes the block', () => {
  const after = applyBlock('', EXPECTED);
  assert.equal(planBlock(after, EXPECTED), 'unchanged');
});

test('planBlock reports "conflict" when the block was edited', () => {
  const before = applyBlock('# Doc\n', EXPECTED);
  const edited = before.replace(EXPECTED, 'something the user wrote instead');
  assert.equal(planBlock(edited, EXPECTED), 'conflict');
});

test('removeBlockIfMatches removes only our block and keeps the rest', () => {
  const before = '# My AGENTS.md\n\nSome existing rules.\n';
  const withBlock = applyBlock(before, EXPECTED);
  const result = removeBlockIfMatches(withBlock, EXPECTED);
  assert.equal(result.outcome, 'removed');
  assert.ok(result.raw.includes('Some existing rules.'));
  assert.ok(!result.raw.includes(EXPECTED));
});

test('removeBlockIfMatches preserves a block the user edited', () => {
  const withBlock = applyBlock('# Doc\n', EXPECTED);
  const edited = withBlock.replace(EXPECTED, 'edited by hand');
  const result = removeBlockIfMatches(edited, EXPECTED);
  assert.equal(result.outcome, 'preserved-modified');
  assert.equal(result.raw, edited);
});

test('removeBlockIfMatches is a no-op when there is no block', () => {
  const result = removeBlockIfMatches('# Doc\n\nno block here\n', EXPECTED);
  assert.equal(result.outcome, 'already-absent');
});

test('a pre-existing file with no trailing newline round-trips exactly through apply and remove', () => {
  const before = '# My AGENTS.md\n\nNo trailing newline here';
  const after = applyBlock(before, EXPECTED);
  assert.ok(after.startsWith(before));
  assert.notEqual(after, `${before}\n`, 'the separator must not silently add a permanent trailing newline to the original content');
  const result = removeBlockIfMatches(after, EXPECTED);
  assert.equal(result.outcome, 'removed');
  assert.equal(result.raw, before);
});

test('a whitespace-only file is preserved byte-for-byte, not replaced wholesale', () => {
  const before = '   \n\n  ';
  const after = applyBlock(before, EXPECTED);
  assert.ok(after.startsWith(before));
  const result = removeBlockIfMatches(after, EXPECTED);
  assert.equal(result.outcome, 'removed');
  assert.equal(result.raw, before);
});

test('content appended after the block by hand is preserved on undo', () => {
  const before = '# Doc\n';
  const withBlock = applyBlock(before, EXPECTED);
  const withUserAddition = `${withBlock}\nA new section the user added later.\n`;
  const result = removeBlockIfMatches(withUserAddition, EXPECTED);
  assert.equal(result.outcome, 'removed');
  assert.equal(result.raw, `${before}\nA new section the user added later.\n`);
});

test('a CRLF file keeps CRLF line endings end to end', () => {
  const before = '# Doc\r\n\r\nSome rules.\r\n';
  const after = applyBlock(before, EXPECTED);
  assert.ok(!after.includes('\r\n\n'), 'must not mix a bare LF in with the CRLF file');
  assert.equal(planBlock(after, EXPECTED), 'unchanged');
  const result = removeBlockIfMatches(after, EXPECTED);
  assert.equal(result.outcome, 'removed');
  assert.equal(result.raw, before);
});

test('a duplicate start marker is malformed: reported as conflict, never touched', () => {
  const withBlock = applyBlock('# Doc\n', EXPECTED);
  const duplicated = `${withBlock}\n${withBlock}`;
  assert.equal(planBlock(duplicated, EXPECTED), 'conflict');
  const result = removeBlockIfMatches(duplicated, EXPECTED);
  assert.equal(result.outcome, 'preserved-modified');
  assert.equal(result.raw, duplicated);
});

test('a start marker with no matching end marker is malformed: conflict, never touched', () => {
  const broken = `# Doc\n\n<!-- soundchecklive:start -->\n${EXPECTED}\n`;
  assert.equal(planBlock(broken, EXPECTED), 'conflict');
  const result = removeBlockIfMatches(broken, EXPECTED);
  assert.equal(result.outcome, 'preserved-modified');
  assert.equal(result.raw, broken);
});

test('readMarkdownFile reports a missing file as not existing', () => {
  const result = readMarkdownFile('/does/not/exist/AGENTS.md');
  assert.equal(result.existed, false);
  assert.equal(result.raw, '');
});

test('isEmptyMarkdown is exact-byte, not whitespace-trimmed: it only deletes a file this tool created from nothing', () => {
  assert.equal(isEmptyMarkdown(''), true);
  assert.equal(isEmptyMarkdown('   \n\n '), false);
  assert.equal(isEmptyMarkdown('# Doc\n'), false);
});
