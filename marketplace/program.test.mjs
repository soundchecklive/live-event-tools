import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { catalog, checkListing, readJson } from './catalog.mjs';
import { checkLogo, marketplace, program } from './program.mjs';
import { communityIssue, listingMatches, partnerRequest, verifiedScope } from './viewer.mjs';

const read = name => readFileSync(new URL(name, import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rows = catalog();
const entry = rows.find(r => r.tool.id === 'luma');
const { tool, sha256 } = entry;
const day = '2030-01-02';
const scope = { id: tool.id, side: 'outputs', collection: 'events', sha256,
  support: 'https://docs.soundchecklive.io/integrations/luma', validUntil: '2030-01-03' };
const maintainer = { id: tool.id, github: 'sample-volunteer', issue: 42 };
const proposal = (native = [], maintainers = []) => marketplace([entry], { native, maintainers }, [], day)[0];
const assets = readJson(new URL('./brands/index.json', import.meta.url));

test('the marketplace is free and checked-in brand provenance agrees with the local artwork', () => {
  assert.deepEqual(program, { listingFee: 0, communityContributions: true, nativeReview: 'partner_program' });
  const all = marketplace();
  for (const { tool, brand, sha256 } of all) {
    assert.equal(sha256, hash(read('listings/' + tool.id + '.json')));
    if (!brand) continue;
    assert.ok(brand.source.startsWith('https://'));
    assert.ok(brand.logo.startsWith('data:image/png;base64,'));
    const bytes = Buffer.from(brand.logo.split(',')[1], 'base64');
    assert.deepEqual(bytes, read('brands/' + tool.id + '.png'));
    assert.equal(hash(bytes), brand.sha256);
  }
});

test('listings need no artwork and cannot assert their own brand, maintenance or approval', () => {
  const fresh = proposal();
  assert.equal(fresh.brand, null);
  assert.equal(fresh.maintainer, null);
  assert.deepEqual(fresh.native, []);
  for (const forbidden of [
    { brand: { logo: 'https://example.org/track' } }, { logo: 'data:image/svg+xml,...' },
    { native: [scope] }, { maintainer }, { listingFee: 10 }, { verified: true },
    { inputs: [{ ...tool.inputs[0], verified: true }] },
  ]) assert.throws(() => checkListing({ ...tool, ...forbidden }));
});

test('a different website, modified image, invalid PNG or unchecked metadata cannot reuse a mark', () => {
  const record = assets.find(a => a.id === tool.id);
  const render = patch => marketplace([entry], { native: [], maintainers: [] }, [{ ...record, ...patch }]);
  for (const change of [
    { homepage: 'https://example.org/' }, { name: 'Different' }, { sha256: '0'.repeat(64) },
    { source: 'javascript:alert()' }, { logo: 'https://example.org/logo.png' }, { id: '../bad' },
  ]) assert.throws(() => render(change));
  for (const malformed of [Buffer.from('<svg/>'), Buffer.alloc(0), Buffer.alloc(65537)]) {
    assert.throws(() => checkLogo(malformed, hash(malformed)), /square PNG/);
  }
});

test('community maintenance, handoff and native review are independent', () => {
  const maintained = proposal([], [maintainer]);
  assert.deepEqual(maintained.maintainer, maintainer);
  assert.deepEqual(maintained.native, []);
  assert.equal(proposal([], [{ ...maintainer, github: 'next' }]).maintainer.github, 'next');
  assert.equal(proposal().maintainer, null);
  assert.equal(proposal([scope]).maintainer, null);
  assert.deepEqual(proposal([scope], [maintainer]).native, [scope]);
  assert.throws(() => proposal([], [maintainer, maintainer]), /duplicate/);
  for (const bad of [{ github: 'a/b' }, { id: 'other' }, { issue: 0 }, { role: 'partner' }]) {
    assert.throws(() => proposal([], [{ ...maintainer, ...bad }]));
  }
});

test('only the exact reviewed operation and digest can qualify, through the last day before expiry', () => {
  const result = proposal([scope]);
  assert.equal(verifiedScope(result, scope, day), result.native[0]);
  assert.equal(verifiedScope(result, { ...scope, side: 'inputs' }, day), undefined);
  assert.equal(verifiedScope(result, { ...scope, collection: 'clients' }, day), undefined);
  assert.equal(verifiedScope(result, scope, scope.validUntil), undefined);
  assert.equal(verifiedScope({ ...result, sha256: 'f'.repeat(64) }, scope, day), undefined);
  for (const record of [{ ...scope, sha256: 'f'.repeat(64) }, { ...scope, validUntil: day }]) {
    assert.deepEqual(proposal([record]).native, []);
  }
  for (const bad of [
    { side: 'read' }, { collection: 'missing' }, { id: 'other' }, { validUntil: '2030-02-30' },
    { support: 'https://example.org/' }, { ticket: 'private' }, { sha256: 'short' },
  ]) assert.throws(() => proposal([{ ...scope, ...bad }]));
  assert.throws(() => proposal([scope, scope]), /duplicate/);
  const file = rows.find(r => r.tool.auth === 'file_export');
  assert.throws(() => marketplace([file], { maintainers: [], native: [
    { ...scope, id: file.tool.id, sha256: file.sha256 },
  ] }, [], day), /listed API operation/);
});

test('status filters operate on the same direction as the collection and field', () => {
  const listing = proposal([{ ...scope, validUntil: '9999-01-01' }], [maintainer]);
  const select = (status, direction) => listingMatches(listing, { events: 'Gigs' },
    { status, direction, collection: 'events', query: 'title' });
  assert.equal(select('open').length, 0);
  assert.equal(select('maintained').length, 2);
  assert.equal(select('verified', 'inputs').length, 0);
  assert.equal(select('verified', 'outputs').length, 1);
});

test('issue links and offline partner drafts retain the chosen direction and contain no sample records', () => {
  const op = { ...tool.outputs[0], side: 'outputs' };
  const url = new URL(communityIssue(tool, op));
  assert.equal(url.origin, 'https://github.com');
  assert.equal(url.searchParams.get('template'), 'connector.yml');
  assert.ok(url.searchParams.get('outputs').includes(op.docs));
  assert.equal(url.searchParams.has('inputs'), false);
  assert.equal(new URL(communityIssue(tool, op, true)).searchParams.get('template'), 'maintainer.yml');
  assert.ok(!new URL(communityIssue()).searchParams.has('tool'));
  const { href, text } = partnerRequest({ ...tool, name: 'Tool & Co #1' }, op);
  assert.ok(href.startsWith('mailto:info@soundchecklive.io?'));
  assert.equal(new URL(href).searchParams.get('body'), text);
  assert.match(text, /Sends events/);
  assert.ok(text.includes(op.docs));
  assert.ok(!text.includes(op.sample.cases[0].input.name));
  assert.ok(!partnerRequest().text.includes(tool.homepage));
});
