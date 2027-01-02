import { UEF_DOCUMENT_FIELDS } from '@soundchecklive/uef';
import { checkListing, listingName, maxListingBytes, toolId, toolName, toolScope, url } from './listing.mjs';
import { locationPaths, sourceField, timedFields } from './mapping.mjs';

const known = new Set(UEF_DOCUMENT_FIELDS.map(field => field.path));
export const emptyPair = () => ({ key: '', path: '', fallback: '' });
export const emptyOperation = () => ({
  side: 'outputs', collection: 'events', docs: '', pairs: [emptyPair()], cases: null,
});

export function suggestId(name) {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 64).replace(/_+$/, '');
}

// Rows stay separate until review so duplicate UEF keys cannot overwrite each other.
export function draftFor(tool) {
  if (!tool) return { id: '', name: '', homepage: '', auth: '', scope: '', operations: [emptyOperation()] };
  const { id, name, homepage, auth, scope } = tool;
  const operations = ['outputs', 'inputs'].flatMap(side => tool[side].map(op => ({
    side, collection: op.collection, docs: op.docs,
    pairs: Object.entries(op.fields).map(([key, path]) => Array.isArray(path)
      ? { key, path: path[0], fallback: path[1] } : { key, path, fallback: '' }),
    cases: op.sample ? JSON.stringify(op.sample.cases, null, 2) : null,
  })));
  return { id, name, homepage, auth, scope, operations };
}

function issue(target, message, operation) {
  throw Object.assign(new Error(message), { target, operation });
}

const https = 'Use a public HTTPS domain without sign-in details, a query or a fragment.';

function identity(tool, tools, originalId) {
  if (!toolName.safeParse(tool.name).success) issue('name', 'Enter a product name of up to 80 characters.');
  if (!toolId.safeParse(tool.id).success) issue('id', 'Start the ID with a lowercase letter. Use lowercase letters, digits and underscores.');
  const existing = tools.find(other => other.id === originalId);
  if (originalId && (!existing || existing.id !== tool.id || existing.name !== tool.name || existing.homepage !== tool.homepage)) {
    issue('source', 'Keep the existing ID, product name and website. Request brand changes separately.');
  }
  for (const other of tools) {
    if (other.id === originalId) continue;
    if (listingName(other.name) === listingName(tool.name)) issue('name', 'Choose ' + other.name + ' from the existing listings to edit it.');
    if (other.id === tool.id) issue('id', 'This ID belongs to ' + other.name + '. Choose another ID or edit that listing.');
  }
  if (!url.safeParse(tool.homepage).success) issue('homepage', 'Enter the product website. ' + https);
  if (!tool.auth) issue('auth', 'Choose how the tool exchanges data. Never enter a key.');
  if (!toolScope.safeParse(tool.scope).success) issue('scope', 'Describe the supported data and any limits in up to 220 characters.');
}

export function fieldsFor(op, index) {
  const fields = Object.create(null);
  if (!op.pairs.length) issue('add-field', 'Add a field to this mapping.', index);
  for (const [i, { key, path, fallback }] of op.pairs.entries()) {
    if (!known.has(op.collection + '[].' + key)) issue('key-' + i, 'Choose a UEF field for row ' + (i + 1) + '.', index);
    if (Object.hasOwn(fields, key)) issue('key-' + i, 'Map ' + key + ' only once in this direction and collection.', index);
    if (!sourceField.safeParse(path).success) {
      issue('path-' + i, 'Enter a provider field for ' + key + ', such as event.name. Omit credentials and expressions.', index);
    }
    if (fallback && (key !== 'location' || op.collection !== 'events' || op.side !== 'outputs')) {
      issue('fallback-' + i, 'Only an event output location accepts a fallback. Clear it or restore the location field.', index);
    }
    if (fallback && !locationPaths.safeParse([path, fallback]).success) {
      issue('fallback-' + i, 'Choose two distinct, non-array paths for the event location.', index);
    }
    fields[key] = fallback ? [path, fallback] : path;
  }
  return fields;
}

export function checkDraft(draft, tools, originalId) {
  const { id, name, homepage, auth, scope, operations } = draft;
  const file = { format: 'uef-listing/v1', id, name, homepage, auth, scope, inputs: [], outputs: [] };
  identity(file, tools, originalId);
  let tests;
  for (const [i, op] of operations.entries()) {
    const { side, collection, docs } = op;
    if (file[side].some(row => row.collection === collection)) {
      issue('collection', 'This direction already has a mapping for ' + collection + '. Add fields there instead.', i);
    }
    if (!url.safeParse(docs).success) issue('docs', 'Add the public reference for this mapping. ' + https, i);
    const row = { collection, docs, fields: fieldsFor(op, i) };
    if (op.cases !== null) {
      if (side !== 'outputs' || collection !== 'events') issue('cases', 'Test cases belong on event outputs only.', i);
      if (op.cases.length > maxListingBytes) issue('cases', 'Keep the listing under 512 KiB.', i);
      tests = i;
      try {
        row.sample = { profile: 'timed-events/v1', cases: JSON.parse(op.cases) };
      } catch {
        issue('cases', 'Enter a JSON array of test cases, or remove the tests.', i);
      }
    }
    file[side].push(row);
  }
  let checked;
  try {
    checked = checkListing(file);
  } catch (error) {
    issue(tests === undefined ? 'source' : 'cases', error.message, tests);
  }
  const text = JSON.stringify(checked.tool, null, 2) + '\n';
  if (new TextEncoder().encode(text).length > maxListingBytes) issue('source', 'Keep the listing under 512 KiB.');
  return { ...checked, text };
}

export function readDraft(text, tools) {
  if (new TextEncoder().encode(text).length > maxListingBytes) throw new Error('Choose a listing of at most 512 KiB.');
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('Choose a valid JSON listing.');
  }
  const { tool } = checkListing(file);
  const original = tools.find(other => other.id === tool.id);
  identity(tool, tools, original?.id);
  return { draft: draftFor(tool), original };
}

// Independent expectations for the timed-events profile. The converter never supplies its own answers.
export function exampleCases(op) {
  const parsed = timedFields.safeParse(fieldsFor(op));
  if (!parsed.success) throw new Error('Map external_id, title, start_time, end_time and timezone to single paths. Only location and location_name are optional.');
  const fields = parsed.data;
  const tests = [
    { id: 'show-1', start: '2027-08-13T02:00:00.000Z', end: '2027-08-13T06:00:00.000Z',
      zone: 'America/New_York', date: '2027-08-12' },
    { id: 'show-2', start: '2027-08-14T13:00:00.000Z', end: '2027-08-15T18:00:00.000Z',
      zone: 'Europe/London', date: '2027-08-14', last: '2027-08-15' },
    { id: 'show-3', start: '2027-08-16T15:00:00.000Z', end: '2027-08-16T18:00:00.000Z', date: '2027-08-16' },
    { id: 'show-4', start: 'invalid', refused: 'start_time' },
  ];
  return tests.map(({ id, start, end, zone, date, last, refused }, index) => {
    const input = Object.create(null);
    function set(path, value) {
      const keys = path.split('.');
      let row = input;
      for (const key of keys.slice(0, -1)) {
        row = row[key] ??= Object.create(null);
        if (typeof row !== 'object') throw new Error('A path cannot be both a field and a parent object.');
      }
      const key = keys.at(-1);
      if (Object.hasOwn(row, key) && row[key] !== value) throw new Error('Choose distinct paths for the sample values.');
      row[key] = value;
    }
    const title = 'Example show ' + (index + 1);
    set(fields.external_id, id);
    set(fields.title, title);
    set(fields.start_time, start);
    if (refused) return { input, refused };
    set(fields.end_time, end);
    const expected = { external_id: id, title, status: 'Tentative', event_date: date };
    if (last) expected.end_date = last;
    else Object.assign(expected, { start_time: start, end_time: end });
    if (zone) {
      set(fields.timezone, zone);
      expected.timezone = zone;
    }
    if (fields.location_name) {
      expected.location_name = 'Example Hall';
      set(fields.location_name, expected.location_name);
    }
    if (fields.location) {
      const path = Array.isArray(fields.location) ? fields.location[index % 2] : fields.location;
      expected.location = path === fields.location_name ? expected.location_name : '1 Example Street';
      set(path, expected.location);
    }
    return { input, expected };
  });
}

function sameData(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameData(a[key], b[key]));
}

const describePath = path => Array.isArray(path) ? path.join(' or ') : path;

// Compare directions independently. Dropping a field or a sample should be visible before submission.
export function listingChanges(original, draft) {
  const changes = [];
  if (!original) return changes;
  if (original.auth !== draft.auth) changes.push('Changed access method');
  if (original.scope !== draft.scope) changes.push('Changed scope and limits');
  for (const side of ['outputs', 'inputs']) {
    const before = new Map(original[side].map(op => [op.collection, op]));
    const after = new Map(draft[side].map(op => [op.collection, op]));
    for (const collection of new Set([...before.keys(), ...after.keys()])) {
      const label = (side === 'outputs' ? 'Sends ' : 'Accepts ') + collection + ' · ';
      const was = before.get(collection);
      const now = after.get(collection);
      if (!was || !now) {
        changes.push(label + (was ? 'Removed mapping' : 'Added mapping'));
        if (was?.sample) changes.push(label + 'Removed test cases');
        continue;
      }
      if (was.docs !== now.docs) changes.push(label + 'Updated documentation');
      if (!sameData(was.sample, now.sample)) {
        changes.push(label + (now.sample ? 'Updated test cases' : 'Removed test cases'));
      }
      for (const key of new Set([...Object.keys(was.fields), ...Object.keys(now.fields)])) {
        const from = was.fields[key];
        const to = now.fields[key];
        if (sameData(from, to)) continue;
        if (!from) changes.push(label + 'Added ' + key + ' (' + describePath(to) + ')');
        else if (!to) changes.push(label + 'Removed ' + key + ' (' + describePath(from) + ')');
        else changes.push(label + 'Changed ' + key + ' from ' + describePath(from) + ' to ' + describePath(to));
      }
    }
  }
  return changes;
}
