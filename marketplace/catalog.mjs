import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { UEF_DOCUMENT_COLLECTIONS, UEF_DOCUMENT_FIELDS } from '@soundchecklive/uef';
import { checkMapping, locationPaths, sourceField } from './mapping.mjs';

const directory = new URL('./listings/', import.meta.url);
const known = new Set(UEF_DOCUMENT_FIELDS.map(f => f.path));
const text = z.string().min(1).regex(/^[^\p{C}<>]+$/u).refine(value => value === value.trim());
export const url = z.url({ protocol: /^https$/ }).max(300).refine(value => {
  const link = new URL(value);
  return !link.username && !link.password && !link.search && !link.hash;
});
const capability = z.strictObject({
  collection: z.string(),
  docs: url,
  fields: z.record(z.string(), sourceField),
});
const listing = z.strictObject({
  format: z.literal('uef-listing/v1'),
  id: z.string().max(64).regex(/^[a-z][a-z0-9_]*$/),
  name: text.max(80),
  homepage: url,
  auth: z.enum(['api_key', 'oauth2', 'file_export']),
  scope: text.max(220),
  inputs: z.array(capability),
  outputs: z.array(capability.extend({
    fields: z.record(z.string(), sourceField.or(locationPaths)),
    sample: z.strictObject({
      profile: z.literal('timed-events/v1'),
      cases: z.array(z.unknown()),
    }).optional(),
  })),
});

export function checkListing(input) {
  const parsed = listing.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error('Invalid listing at ' + (issue.path.join('.') || 'root') + ' (' + issue.code + ')');
  }
  const tool = parsed.data;
  if (!tool.inputs.length && !tool.outputs.length) throw new Error('List at least one input or output');
  let tested;
  for (const direction of ['inputs', 'outputs']) {
    const seen = new Set();
    for (const { collection, fields, sample } of tool[direction]) {
      if (!Object.hasOwn(UEF_DOCUMENT_COLLECTIONS, collection)) throw new Error('Unknown UEF collection');
      if (seen.has(collection)) throw new Error('Duplicate collection in ' + direction);
      seen.add(collection);
      if (!Object.keys(fields).length) throw new Error('List at least one field per collection');
      for (const [key, path] of Object.entries(fields)) {
        if (!known.has(collection + '[].' + key)) throw new Error('Unknown UEF field in ' + collection);
        if (Array.isArray(path) && (collection !== 'events' || key !== 'location')) {
          throw new Error('Only an event output location can have a fallback');
        }
      }
      if (sample) {
        if (collection !== 'events') throw new Error('Only event outputs have an executable profile');
        tested = checkMapping({ id: tool.id, fields, cases: sample.cases });
      }
    }
  }
  return { tool, tested };
}

function readDocument(file) {
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 512 * 1024) throw new Error('Expected a JSON file of at most 512 KiB');
  try {
    const bytes = readFileSync(file);
    return { data: JSON.parse(bytes.toString('utf8')), sha256: createHash('sha256').update(bytes).digest('hex') };
  } catch {
    throw new Error('Cannot read JSON');
  }
}

export const readJson = file => readDocument(file).data;

export function catalog(folder = directory) {
  const names = new Set();
  const results = [];
  for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !/^[a-z][a-z0-9_]*\.json$/.test(entry.name)) {
      throw new Error('Only regular <tool_id>.json files belong in listings/');
    }
    try {
      const { data, sha256 } = readDocument(new URL(entry.name, folder));
      const result = checkListing(data);
      if (entry.name !== result.tool.id + '.json') throw new Error('Filename must match the tool ID');
      const key = result.tool.name.normalize('NFKC').toLowerCase();
      if (names.has(key)) throw new Error('Improve the existing listing instead of duplicating its name');
      names.add(key);
      results.push({ ...result, sha256 });
    } catch (error) {
      throw new Error(entry.name + ' — ' + error.message);
    }
  }
  if (!results.length) throw new Error('No listings found');
  return results;
}
