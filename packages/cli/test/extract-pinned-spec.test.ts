import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { SOURCES } from '../scripts/openapi/extract-config.mjs';
import { extractPinnedSpec, FIXTURES_DIR, PINNED_PATH, ROOT } from '../scripts/openapi/extract-pinned-spec.mjs';
import { loadPinnedSpec } from '../scripts/openapi/generate.mjs';

test('openapi/pinned-operations.json matches a fresh extraction from the authoritative sources', () => {
  const fresh = extractPinnedSpec();
  const committed = loadPinnedSpec();
  assert.deepEqual(
    committed,
    fresh,
    `${PINNED_PATH} does not match \`npm run extract:api-client-spec\`; re-run it and commit the result`
  );
});

test('extraction drops unread fields but keeps every field the CLI consumes', () => {
  const spec = extractPinnedSpec();
  const directoryCity = spec.components.DirectoryCity;
  assert.ok(directoryCity);
  assert.deepEqual(Object.keys(directoryCity.properties).sort(), [
    'city',
    'city_key',
    'country',
    'region',
    'venue_count',
  ]);
  assert.ok(!('venue_hotel_count' in directoryCity.properties));
  assert.ok(!('photo_credit' in directoryCity.properties));
});

test('extraction keeps the directory-detail hotels field opaque instead of resolving HotelSummary', () => {
  const spec = extractPinnedSpec();
  const detail = spec.operations.find((operation) => operation.operationId === 'v1PublicDirectoryCitiesDetail');
  assert.ok(detail?.response);
  assert.deepEqual(detail.response.schema.properties.hotels, { type: 'array', items: { type: 'unknown' } });
  assert.ok(!('showcase' in detail.response.schema.properties));
});

test('extraction resolves the production server url from the public API spec', () => {
  const spec = extractPinnedSpec();
  assert.equal(spec.server.url, 'https://api.soundchecklive.io');
});

test('every vendored fixture is pinned at the exact ref its source declares', () => {
  for (const [sourceKey, source] of Object.entries(SOURCES)) {
    const fixturePath = path.join(FIXTURES_DIR, `${sourceKey}.json`);
    const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    assert.equal(
      fixture['x-fixture-ref'],
      source.ref,
      `${fixturePath} is stale for ${sourceKey}; run \`npm run refresh:api-client-fixtures\``
    );
  }
});

test('extraction works with no `git` on PATH (vendored fixtures, no history required)', () => {
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', "import('./scripts/openapi/extract-pinned-spec.mjs').then((m) => m.extractPinnedSpec())"],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: '' } }
  );
  assert.equal(result.status, 0, result.stderr);
});
