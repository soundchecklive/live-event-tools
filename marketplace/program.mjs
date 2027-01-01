import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { catalog, readJson, url } from './catalog.mjs';

export const program = { listingFee: 0, communityContributions: true, nativeReview: 'partner_program' };
const id = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const curation = z.strictObject({
  maintainers: z.array(z.strictObject({
    id,
    github: z.string().max(39).regex(/^[a-z\d]+(?:-[a-z\d]+)*$/i),
    issue: z.number().int().positive(),
  })),
  native: z.array(z.strictObject({
    id, sha256,
    side: z.enum(['inputs', 'outputs']),
    collection: id,
    support: url.refine(value => /^https:\/\/docs\.soundchecklive\.io\/(?:integrations|settings|features)(?:\/[a-z0-9_-]+)+$/.test(value)),
    validUntil: z.iso.date(),
  })),
});
const brands = z.array(z.strictObject({
  id, name: z.string(), homepage: url, source: url, sha256,
}));

export function checkLogo(bytes, expected) {
  const size = bytes.length >= 24 ? bytes.readUInt32BE(16) : 0;
  if (bytes.length > 65536 || bytes.subarray(0, 16).toString('hex') !== '89504e470d0a1a0a0000000d49484452' ||
      size < 32 || size > 512 || size !== bytes.readUInt32BE(20) ||
      createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw new Error('Expected the reviewed square PNG (32–512 px, up to 64 KiB)');
  }
  return 'data:image/png;base64,' + bytes.toString('base64');
}

function brandFor(tool, record) {
  if (!record) return null;
  if (tool.name !== record.name || tool.homepage !== record.homepage) {
    throw new Error('Review brand identity for ' + tool.id + ' before changing the name or website');
  }
  const file = new URL('./brands/' + tool.id + '.png', import.meta.url);
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 65536) throw new Error('Expected a local logo of at most 64 KiB');
  const { source, sha256 } = record;
  return { source, sha256, logo: checkLogo(readFileSync(file), sha256) };
}

function unique(rows, ids, key = row => row.id) {
  const seen = new Set();
  for (const row of rows) {
    if (!ids.has(row.id) || seen.has(key(row))) throw new Error('Unknown or duplicate record for ' + row.id);
    seen.add(key(row));
  }
}

export function marketplace(
  rows = catalog(),
  decisions = readJson(new URL('./curation.json', import.meta.url)),
  assets = readJson(new URL('./brands/index.json', import.meta.url)),
  today = new Date().toISOString().slice(0, 10),
) {
  const { maintainers, native } = curation.parse(decisions);
  const marks = brands.parse(assets);
  const ids = new Set(rows.map(row => row.tool.id));
  unique(marks, ids);
  unique(maintainers, ids);
  unique(native, ids, r => [r.id, r.side, r.collection].join('/'));
  return rows.map(row => {
    const { tool, sha256 } = row;
    const verified = native.filter(r => r.id === tool.id && r.sha256 === sha256 && today < r.validUntil);
    for (const record of verified) {
      if (tool.auth === 'file_export' || !tool[record.side].some(op => op.collection === record.collection)) {
        throw new Error('Native review does not match a listed API operation for ' + tool.id);
      }
    }
    return {
      ...row,
      brand: brandFor(tool, marks.find(m => m.id === tool.id)),
      maintainer: maintainers.find(r => r.id === tool.id) ?? null,
      native: verified,
    };
  });
}
