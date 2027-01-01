import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { UEF_DOCUMENT_COLLECTIONS, UEF_DOCUMENT_FIELDS, validateUef } from '@soundchecklive/uef';
import { catalog, checkListing } from './catalog.mjs';
import { preview } from './mapping.mjs';
import { compare, matches, taxonomy } from './viewer.mjs';

const load = id => JSON.parse(readFileSync(new URL('./listings/' + id + '.json', import.meta.url), 'utf8'));
const fixtures = catalog();
const luma = load('luma');
const google = load('google_calendar');
const { tested } = checkListing(luma);
const event = luma.outputs[0];
const base = event.sample.cases[0].input;
const labels = Object.fromEntries(Object.entries(UEF_DOCUMENT_COLLECTIONS).map(([id, row]) => [id, row.label]));
const run = (...args) => spawnSync(process.execPath,
  [fileURLToPath(new URL('./cli.mjs', import.meta.url)), ...args], { encoding: 'utf8' });

test('every checked-in listing is discoverable, with evidence only on tested operations', () => {
  assert.equal(new Set(fixtures.map(r => r.tool.id)).size, fixtures.length);
  assert.ok(fixtures.length);
  for (const { tool, tested } of fixtures) {
    assert.equal(Boolean(tested), tool.outputs.some(row => row.sample));
    if (tested) assert.equal(validateUef(tested.example).valid, true);
  }
});

test('can propose either direction without code, credentials or a sample', () => {
  const tool = { ...luma, id: 'stage', name: 'Stage', outputs: [] };
  const result = checkListing(tool);
  assert.equal(result.tested, undefined);
  const rows = [{ collection: 'events', docs: tool.homepage, fields: { 'days[].run_of_show[].name': 'days[].cues[].name' } }];
  assert.deepEqual(checkListing({ ...tool, inputs: [], outputs: rows }).tool.outputs, rows);
});

for (const [name, invalid] of [
  ['activation', { stage: 'live' }],
  ['a trust badge', { partner: true }],
  ['a non-HTTPS homepage', { homepage: 'http://example.org/' }],
  ['a link with query data', { homepage: 'https://example.org/?data=private' }],
  ['a link with user info', { homepage: 'https://name@example.org/' }],
  ['a path as a tool ID', { id: '../stage' }],
  ['an empty contribution', { inputs: [], outputs: [] }],
  ['the same output twice', { outputs: [event, event] }],
  ['an executable input', { inputs: [event] }],
  ['a non-UEF collection', { inputs: [{ ...luma.inputs[0], collection: 'orders' }] }],
  ['a field under the wrong collection', { inputs: [{ ...luma.inputs[0], collection: 'clients' }] }],
  ['a credential-like path', { outputs: [{ ...event, fields: { title: 'auth.api_key' } }] }],
  ['an expression', { outputs: [{ ...event, fields: { title: 'getName()' } }] }],
  ['an inherited key', { outputs: [{ ...event, fields: { title: 'constructor.name' } }] }],
  ['a non-event executable profile', { outputs: [{ ...event, collection: 'clients', fields: { name: 'name' } }] }],
  ['a repeated mapping', { outputs: [{ ...event, fields: { ...event.fields, title: 'id' } }] }],
]) {
  test('rejects ' + name, () => assert.throws(() => checkListing({ ...luma, ...invalid })));
}

test('outcome drift, unneeded sample data and missing case coverage block a submission', () => {
  for (const mutate of [
    rows => { rows[0].expected.event_date = '2099-01-01'; },
    rows => { rows[0].input.internal = 'extra'; },
    rows => { rows[0].input.name = null; },
    rows => { rows[0].expected.status = 'Booked'; },
    rows => { rows[3].refused = 'timezone'; },
    rows => { rows.splice(1, 1); },
    rows => { rows.splice(2, 1); },
    rows => { rows.push(rows[0]); },
  ]) {
    const draft = structuredClone(luma);
    mutate(draft.outputs[0].sample.cases);
    assert.throws(() => checkListing(draft));
  }
});

test('a preview emits only UEF fields, independent of input order and unrelated data', () => {
  const rows = event.sample.cases.filter(row => row.expected).map(row => ({ ...row.input, extra: 'not exported' }));
  const result = preview(tested.mapping, rows);
  assert.deepEqual(result, tested.example);
  assert.equal(validateUef(result).valid, true);
  assert.deepEqual(preview(tested.mapping, rows.reverse()).events.reverse(), result.events);
  assert.deepEqual(result.source, { type: 'INGESTION', name: 'luma' });
  assert.equal(result.schema_version, '2.0');
});

test('the operating day uses local wall time before and at 06:00 across both clock changes', () => {
  for (const [date, start, endOffset] of [['2027-03-13', '-08:00', '-07:00'], ['2027-11-06', '-07:00', '-08:00']]) {
    const next = date === '2027-03-13' ? '2027-03-14' : '2027-11-07';
    const map = time => preview(tested.mapping, [{
      ...base, start_at: date + 'T21:00:00' + start, end_at: next + 'T' + time + endOffset,
    }]).events[0];
    assert.ok(map('05:59:59').end_time);
    assert.equal(map('06:00:00').end_date, next);
    assert.equal(map('06:00:00').start_time, undefined);
  }
});

test('a missing timezone keeps the UTC date without asserting a zone', () => {
  const [row] = preview(tested.mapping, [{ id: 'sample', name: 'Rehearsal', start_at: '2027-02-09T23:30:00-08:00' }]).events;
  assert.equal(row.event_date, '2027-02-10');
  assert.equal(Object.hasOwn(row, 'timezone'), false);
});

test('a bad row or duplicate fails a whole preview without printing source data', () => {
  for (const invalid of [
    { id: null }, { id: ' ' }, { name: '' }, { start_at: '2027-02-30T01:00:00Z' },
    { start_at: '2027-03-01T09:30:00' }, { end_at: 'bad' }, { end_at: '2001-01-01T00:00:00Z' },
    { timezone: 'Unknown/Place' }, { timezone: '+04:00' },
  ]) {
    const row = { ...base, id: 'private', ...invalid };
    assert.throws(() => preview(tested.mapping, [base, row]), /^Error: Row 2 refused at \w+$/);
  }
  assert.throws(() => preview(tested.mapping, [base, { ...base, id: ' ' + base.id }]), /Duplicate/);
  assert.throws(() => preview(tested.mapping, []), /nonempty/);
});

test('a contributor can enhance the example with nested provider fields', () => {
  const tool = structuredClone(luma);
  const [output] = tool.outputs;
  output.fields.location_name = 'room.name';
  for (const item of output.sample.cases) {
    if (item.input.geo_address_json) item.input.room = { name: item.input.geo_address_json.address };
  }
  const [row] = output.sample.cases;
  row.input.room = { name: 'Studio B' };
  row.expected.location_name = 'Studio B';
  assert.equal(checkListing(tool).tested.example.events[0].location_name, 'Studio B');
  row.input.room.unmapped = 'extra';
  assert.throws(() => checkListing(tool), /mapped string fields/);
});

test('a matching collection and field must occur in the requested direction', () => {
  const filter = { direction: 'outputs', collection: 'events', query: 'external id' };
  assert.equal(matches(luma, labels, filter).length, 1);
  assert.equal(matches(luma, labels, { ...filter, direction: 'inputs' }).length, 0);
  assert.equal(matches(luma, labels, { ...filter, collection: 'clients' }).length, 0);
  assert.equal(matches(google, labels, { ...filter, query: 'start.dateTime' }).length, 1);
});

test('a location fallback is explicit, searchable and limited to the event output', () => {
  const tool = structuredClone(luma);
  const [output] = tool.outputs;
  const paths = ['geo_address_json.full_address', 'geo_address_json.address'];
  assert.deepEqual(output.fields.location, paths);
  const { mapping } = checkListing(tool).tested;
  for (const value of [undefined, null, '', ' ']) {
    const row = { ...base, geo_address_json: { full_address: value, address: 'Studio B' } };
    assert.equal(preview(mapping, [row]).events[0].location, 'Studio B');
  }
  const found = matches(tool, labels, { query: paths[1], direction: 'outputs' });
  assert.equal(found.length, 1);
  assert.equal(compare(tool, google, 'events').find(r => r.key === 'location').from, paths.join(' or '));
  tool.inputs[0].fields.location = paths;
  assert.throws(() => checkListing(tool));
  tool.inputs = [];
  output.fields.external_id = paths;
  assert.throws(() => checkListing(tool), /fallback/);
});

test('directional comparisons expose gaps and exclude self-links and unsupported collections', () => {
  const result = compare(luma, google, 'events');
  assert.equal(result.filter(r => r.from && r.to).length, 5);
  const reverse = compare(google, load('soundcheck'), 'events');
  assert.deepEqual(reverse.find(r => r.key === 'venue_ref'), { key: 'venue_ref', from: null, to: 'venue_ref' });
  assert.deepEqual(compare(luma, luma, 'events'), []);
  assert.deepEqual(compare(google, load('pretix'), 'events'), []);
  assert.deepEqual(compare(luma, google, 'clients'), []);
});

test('the field browser includes the whole public taxonomy and reports both directions', () => {
  const data = { listings: fixtures, fields: UEF_DOCUMENT_FIELDS };
  assert.equal(taxonomy(data, '', '').length, UEF_DOCUMENT_FIELDS.length);
  const [title] = taxonomy(data, 'events', 'events[].title');
  assert.ok(title.outputs.includes('pretix'));
  assert.ok(!title.inputs.includes('pretix'));
  assert.ok(taxonomy(data, 'events', 'run of show').some(row => row.path.endsWith('run_of_show[].name')));
});

test('CLI emits usable JSON only on success and never runs a reference as a connector', () => {
  const result = run('preview', 'luma');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), tested.example);
  const invalid = run('preview', 'pretix');
  assert.notEqual(invalid.status, 0);
  assert.equal(invalid.stdout, '');
  assert.match(invalid.stderr, /tested event output/);
});
