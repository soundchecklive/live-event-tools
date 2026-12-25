import test from 'node:test';
import assert from 'node:assert/strict';

import { checkFresh, generateSource, loadPinnedSpec, OUTPUT_PATH, PINNED_PATH } from '../scripts/openapi/generate.mjs';
import {
  AGENT_CLAIM_POLL_PATH,
  AGENT_CLAIM_START_PATH,
  buildAgentClaimsCreateRequest,
  buildAgentClaimsTokenCreateRequest,
  buildDirectoryCitiesListRequest,
  buildDirectoryCityDetailRequest,
  DEFAULT_API_URL,
  DIRECTORY_CITIES_PATH,
  directoryCityPath,
} from '../src/generated/apiClient.generated.ts';

test('src/generated/apiClient.generated.ts matches a fresh run of the generator', () => {
  const { fresh, committed } = checkFresh();
  assert.equal(
    committed,
    fresh,
    `${OUTPUT_PATH} does not match a fresh generation from ${PINNED_PATH}; run \`npm run generate:api-client\` and commit the result`
  );
});

test('generateSource is deterministic for the same pinned input', () => {
  const spec = loadPinnedSpec();
  assert.equal(generateSource(spec), generateSource(spec));
});

test('generated paths match the pinned operations they were produced from', () => {
  const spec = loadPinnedSpec();
  const byExportName = new Map(spec.operations.map((operation) => [operation.pathExportName, operation.path]));
  assert.equal(DIRECTORY_CITIES_PATH, byExportName.get('DIRECTORY_CITIES_PATH'));
  assert.equal(AGENT_CLAIM_START_PATH, byExportName.get('AGENT_CLAIM_START_PATH'));
  assert.equal(AGENT_CLAIM_POLL_PATH, byExportName.get('AGENT_CLAIM_POLL_PATH'));
  assert.equal(DEFAULT_API_URL, spec.server.url);
});

test('directoryCityPath encodes the city key and matches the pinned path template', () => {
  assert.equal(directoryCityPath('austin--tx--us'), '/api/v1/public/directory/cities/austin--tx--us');
  assert.equal(directoryCityPath('a b/c'), '/api/v1/public/directory/cities/a%20b%2Fc');
});

test('buildDirectoryCitiesListRequest returns a GET descriptor with no body', () => {
  assert.deepEqual(buildDirectoryCitiesListRequest(), { method: 'GET', path: DIRECTORY_CITIES_PATH });
});

test('buildDirectoryCityDetailRequest encodes the city key into the path', () => {
  assert.deepEqual(buildDirectoryCityDetailRequest('a b/c'), {
    method: 'GET',
    path: '/api/v1/public/directory/cities/a%20b%2Fc',
  });
});

test('buildAgentClaimsCreateRequest POSTs to the start path with a JSON-serialized body', () => {
  const request = buildAgentClaimsCreateRequest({ client_name: 'soundchecklive-cli' });
  assert.equal(request.method, 'POST');
  assert.equal(request.path, AGENT_CLAIM_START_PATH);
  assert.deepEqual(JSON.parse(request.body), { client_name: 'soundchecklive-cli' });
});

test('buildAgentClaimsCreateRequest omits undefined optional fields from the serialized body', () => {
  const request = buildAgentClaimsCreateRequest({});
  assert.equal(request.body, '{}');
});

test('buildAgentClaimsTokenCreateRequest POSTs to the poll path with the claim token', () => {
  const request = buildAgentClaimsTokenCreateRequest({ claim_token: 'actk_abc123' });
  assert.equal(request.method, 'POST');
  assert.equal(request.path, AGENT_CLAIM_POLL_PATH);
  assert.deepEqual(JSON.parse(request.body), { claim_token: 'actk_abc123' });
});

test('every pinned operation carries an x-provenance source entry', () => {
  const spec = loadPinnedSpec();
  const provenance = spec['x-provenance'];
  assert.ok(Array.isArray(provenance?.sources) && provenance.sources.length > 0);
  const coveredOperationIds = new Set(provenance.sources.flatMap((source) => source.operationIds ?? []));
  for (const operation of spec.operations) {
    assert.ok(
      coveredOperationIds.has(operation.operationId),
      `${operation.operationId} has no x-provenance source entry`
    );
  }
  for (const source of provenance.sources) {
    assert.match(source.ref, /^[0-9a-f]{40}$/, `source ref ${JSON.stringify(source.ref)} is not a full commit sha`);
  }
});
