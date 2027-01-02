import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateUef } from '@soundchecklive/uef';
import { catalog, checkListing } from './catalog.mjs';
import { checkDraft, draftFor, emptyOperation, exampleCases, listingChanges, readDraft, suggestId } from './draft.mjs';
import { maxListingBytes } from './listing.mjs';

const tools = catalog().map(row => row.tool);
const luma = tools.find(t => t.id === 'luma');
const docs = 'https://example.org/docs/events';
const pair = (key, path, fallback = '') => ({ key, path, fallback });
const timed = () => ({
  ...emptyOperation(), docs, pairs: [
    pair('external_id', 'event.id'), pair('title', 'event.name'), pair('timezone', 'zone'),
    pair('start_time', 'times.start'), pair('end_time', 'times.end'), pair('location_name', 'room.name'),
    pair('location', 'room.address', 'room.name'),
  ],
});
const create = () => ({
  id: 'stage_book', name: 'Stage Book', homepage: 'https://example.org/', scope: 'Synthetic shows.',
  auth: 'oauth2', operations: [timed()],
});

test('edit and reopen every tool without altering examples, field order or the published catalog', () => {
  for (const tool of tools) {
    const saved = structuredClone(tool);
    const draft = draftFor(tool);
    const { text, tested } = checkDraft(draft, tools, tool.id);
    assert.deepEqual(JSON.parse(text), saved);
    assert.deepEqual(checkListing(JSON.parse(text)).tested, tested);
    assert.deepEqual(readDraft(text, tools), { draft, original: saved });
    assert.deepEqual(listingChanges(tool, JSON.parse(text)), []);
    draft.operations[0].pairs[0].path = 'change';
    draft.operations[0].cases = '[]';
    assert.deepEqual(tool, saved);
  }
});

test('name suggestions are stable, lowercase, bounded and editable', () => {
  assert.equal(suggestId(' 24 / Stáge & Book® '), 'stage_book');
  assert.equal(suggestId('1'), '');
  assert.equal(suggestId('a'.repeat(80)).length, 64);
});

test('a new tool can list both directions and nested fields without executable cases', () => {
  const draft = create();
  draft.operations.push({ ...emptyOperation(), side: 'inputs', docs, pairs: [
    pair('days[].run_of_show[].name', 'days[].cues[].name'),
  ] });
  const file = checkDraft(draft, tools);
  assert.equal(file.tested, undefined);
  assert.equal(file.tool.inputs[0].fields['days[].run_of_show[].name'], 'days[].cues[].name');
  assert.deepEqual(file.tool.outputs[0].fields.location, ['room.address', 'room.name']);
  assert.deepEqual(readDraft(file.text, tools).draft, draft);
  assert.deepEqual(checkListing(JSON.parse(file.text)).tool, file.tool);
  assert.deepEqual(Object.keys(file.tool), ['format', 'id', 'name', 'homepage', 'auth', 'scope', 'inputs', 'outputs']);
});

test('synthetic cases use nested paths, a location fallback, independent dates and a refusal', () => {
  const draft = create();
  const op = draft.operations[0];
  const cases = exampleCases(op);
  op.cases = JSON.stringify(cases);
  const { tested, text } = checkDraft(draft, tools);
  const [night, festival, utc] = tested.example.events;
  assert.equal(night.event_date, '2027-08-12');
  assert.equal(night.location, '1 Example Street');
  assert.equal(festival.end_date, '2027-08-15');
  assert.equal(festival.location, 'Example Hall');
  assert.equal(utc.timezone, undefined);
  assert.equal(cases[3].refused, 'start_time');
  assert.equal(validateUef(tested.example).valid, true);
  assert.deepEqual(checkListing(JSON.parse(text)).tested, tested);
  assert.equal(readDraft(text, tools).original, undefined);
  cases[0].expected.event_date = '2027-08-13';
  op.cases = JSON.stringify(cases);
  assert.throws(() => checkDraft(draft, tools), /Case 1 differs/);
});

test('test data must match the complete expected record, independent of key order', () => {
  const draft = draftFor(luma);
  const op = draft.operations[0];
  const cases = JSON.parse(op.cases);
  cases[0].expected = Object.fromEntries(Object.entries(cases[0].expected).reverse());
  op.cases = JSON.stringify(cases);
  assert.ok(checkDraft(draft, tools, luma.id).tested);
  cases[0].expected.notes = 'Extra field';
  op.cases = JSON.stringify(cases);
  assert.throws(() => checkDraft(draft, tools, luma.id), /Case 1 differs/);
});

test('cases cannot disappear silently or travel to a different direction', () => {
  const draft = draftFor(luma);
  const op = draft.operations[0];
  const original = op.cases;
  op.cases = '';
  assert.throws(() => checkDraft(draft, tools, luma.id), /JSON array/);
  op.cases = original;
  op.side = 'inputs';
  op.pairs.at(-1).fallback = '';
  assert.throws(() => checkDraft(draft, tools, luma.id), /event outputs only/);
  op.side = 'outputs';
  op.pairs[1].path = 'changed';
  assert.throws(() => checkDraft(draft, tools, luma.id), /mapped string fields|Case 1/);
});

for (const [reason, mutate, pattern] of [
  ['catalog ID', draft => draft.id = 'luma', /belongs to/],
  ['normalized catalog name', draft => draft.name = 'ＬUMA', /existing listings/],
  ['reserved provider path', (_, op) => op.pairs[0].path = 'data.access_token', /Omit credentials/],
  ['expression', (_, op) => op.pairs[0].path = 'event.getId()', /provider field/],
  ['local docs', (_, op) => op.docs = 'https://localhost:8080', /public HTTPS/],
  ['IP address', draft => draft.homepage = 'https://127.1/', /public HTTPS/],
  ['private domain', draft => draft.homepage = 'https://stage.internal/', /public HTTPS/],
  ['missing docs', (_, op) => op.docs = '', /HTTPS/],
  ['partial website', draft => draft.homepage = 'https://', /product website/],
  ['query in website', draft => draft.homepage += '?foo=1', /HTTPS/],
  ['wrong collection', (_, op) => op.pairs[0].key = 'days[].unknown', /Choose a UEF field/],
  ['duplicate mapping', (draft, op) => draft.operations.push(op), /already has a mapping/],
  ['duplicate field', (_, op) => op.pairs.push(op.pairs[0]), /only once/],
  ['missing fields', (_, op) => op.pairs = [], /Add a field/],
  ['unexpected fallback', (_, op) => op.pairs[0].fallback = 'alt', /Only an event output location/],
  ['duplicate fallback', (_, op) => op.pairs.at(-1).fallback = 'room.address', /two distinct/],
]) {
  test('a draft reports a fixable error for ' + reason, () => {
    const draft = create();
    mutate(draft, draft.operations[0]);
    assert.throws(() => checkDraft(draft, tools), error => pattern.test(error.message) && Boolean(error.target));
  });
}

test('example generation requires the timed profile and non-conflicting paths', () => {
  const op = timed();
  op.pairs[0].path = 'event';
  assert.throws(() => exampleCases(op), /parent object/);
  op.pairs[0].path = 'event.name';
  assert.throws(() => exampleCases(op), /distinct paths/);
  op.pairs.shift();
  assert.throws(() => exampleCases(op), /external_id/);
});

test('only data-only listings can be reopened, with the original identity for known IDs', () => {
  for (const extra of [{ native: [] }, { maintainer: {} }, { brand: {} }, { stage: 'live' },
    { homepage: 'https://example.org/' }, { name: 'A different brand' }]) {
    assert.throws(() => readDraft(JSON.stringify({ ...luma, ...extra }), tools));
  }
  assert.throws(() => readDraft('not JSON', tools), /valid JSON/);
  assert.throws(() => readDraft('é'.repeat(maxListingBytes / 2 + 1), tools), /512 KiB/);
  const edit = draftFor(luma);
  edit.id = 'other';
  assert.throws(() => checkDraft(edit, tools, luma.id), /existing ID/);
});

test('the review summary separates inputs, outputs, field edits and loss of evidence', () => {
  const edit = structuredClone(luma);
  edit.inputs[0].fields.title = 'summary';
  delete edit.inputs[0].fields.end_time;
  edit.inputs[0].fields.notes = 'memo';
  edit.outputs = [];
  assert.deepEqual(listingChanges(luma, edit), [
    'Sends events · Removed mapping', 'Sends events · Removed test cases',
    'Accepts events · Changed title from name to summary', 'Accepts events · Removed end_time (end_at)',
    'Accepts events · Added notes (memo)',
  ]);
});

test('reordering example properties alone is not a change for review', () => {
  const edit = structuredClone(luma);
  const first = edit.outputs[0].sample.cases[0];
  first.input = Object.fromEntries(Object.entries(first.input).reverse());
  assert.deepEqual(listingChanges(luma, edit), []);
});
