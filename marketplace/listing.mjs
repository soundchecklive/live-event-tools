import { z } from 'zod';
import { UEF_DOCUMENT_COLLECTIONS, UEF_DOCUMENT_FIELDS } from '@soundchecklive/uef';
import { checkMapping, locationPaths, sourceField } from './mapping.mjs';

export const maxListingBytes = 512 * 1024;
export const listingName = value => value.normalize('NFKC').toLowerCase();
const known = new Set(UEF_DOCUMENT_FIELDS.map(f => f.path));
const text = z.string().min(1).regex(/^[^\p{C}<>]+$/u).refine(value => value === value.trim());
export const toolId = z.string().max(64).regex(/^[a-z][a-z0-9_]*$/);
export const toolName = text.max(80);
export const toolScope = text.max(220);
export const url = z.url({ protocol: /^https$/ }).max(300).refine(value => {
  if (!URL.canParse(value)) return false;
  const link = new URL(value);
  return /^https:\/\/[^\s\\?#]+$/i.test(value) && !link.username && !link.password &&
    link.hostname.includes('.') && !/^\d+(?:\.\d+){3}$/.test(link.hostname) &&
    !/\.(?:localhost|local|internal)\.?$/i.test(link.hostname);
});
const capability = z.strictObject({
  collection: z.string(),
  docs: url,
  fields: z.record(z.string(), sourceField),
});
const listing = z.strictObject({
  format: z.literal('uef-listing/v1'),
  id: toolId,
  name: toolName,
  homepage: url,
  auth: z.enum(['api_key', 'oauth2', 'file_export']),
  scope: toolScope,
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
