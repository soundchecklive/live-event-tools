import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { checkListing, listingName, maxListingBytes } from './listing.mjs';

export { checkListing, url } from './listing.mjs';

const directory = new URL('./listings/', import.meta.url);

function readDocument(file) {
  const info = lstatSync(file);
  if (!info.isFile() || info.size > maxListingBytes) throw new Error('Expected a JSON file of at most 512 KiB');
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
      const key = listingName(result.tool.name);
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
