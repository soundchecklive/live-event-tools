#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  OPERATIONS,
  SCHEMA_FIELD_ALLOWLIST,
  SCHEMA_TS_NAMES,
  SERVER_URL_SOURCE,
  SOURCES,
} from './extract-config.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PINNED_PATH = path.join(ROOT, 'openapi', 'pinned-operations.json');
export const FIXTURES_DIR = path.join(ROOT, 'openapi', 'fixtures');

function readFixture(sourceKey, cache) {
  const cached = cache.get(sourceKey);
  if (cached) return cached;
  const fixturePath = path.join(FIXTURES_DIR, `${sourceKey}.json`);
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const expectedRef = SOURCES[sourceKey].ref;
  if (fixture['x-fixture-ref'] !== expectedRef) {
    throw new Error(
      `${path.relative(ROOT, fixturePath)} is pinned at ${fixture['x-fixture-ref']}, but extract-config.mjs points ${sourceKey} at ${expectedRef}; run \`npm run refresh:api-client-fixtures\` and commit the result`
    );
  }
  cache.set(sourceKey, fixture);
  return fixture;
}

function findOperation(doc, operationId) {
  for (const [requestPath, pathItem] of Object.entries(doc.paths ?? {})) {
    for (const [method, op] of Object.entries(pathItem)) {
      if (op?.operationId === operationId) return { path: requestPath, method: method.toUpperCase(), op };
    }
  }
  throw new Error(`operationId ${operationId} not found in spec`);
}

function schemaRefName(ref) {
  const prefix = '#/components/schemas/';
  if (!ref.startsWith(prefix)) throw new Error(`unsupported $ref shape: ${ref}`);
  return ref.slice(prefix.length);
}

function extractScalar(schema) {
  const out = { type: schema.type };
  if (schema.enum) out.enum = schema.enum;
  if (schema.nullable) out.nullable = true;
  return out;
}

function extractObjectSchema(doc, schema, allowProps, components, opaqueProps = []) {
  const definedProps = Object.keys(schema.properties ?? {});
  if (allowProps) {
    const missing = allowProps.filter((name) => !definedProps.includes(name));
    if (missing.length > 0) throw new Error(`allowlisted field(s) not in schema: ${missing.join(', ')}`);
  }
  const required = new Set(schema.required ?? []);
  const properties = {};
  const keptRequired = [];
  for (const name of allowProps ?? definedProps) {
    const opaque = opaqueProps.includes(name);
    properties[name] = extractSchema(doc, schema.properties[name], components, opaque);
    if (required.has(name)) keptRequired.push(name);
  }
  return { type: 'object', required: keptRequired, properties };
}

function extractSchema(doc, schema, components, opaque = false) {
  if (opaque) {
    if (schema.type === 'array') return { type: 'array', items: extractSchema(doc, schema.items, components, true) };
    return { type: 'unknown' };
  }
  if (schema.$ref) {
    const authoritativeName = schemaRefName(schema.$ref);
    const tsName = SCHEMA_TS_NAMES[authoritativeName];
    if (!tsName) throw new Error(`no SCHEMA_TS_NAMES entry for ${authoritativeName}`);
    if (!components.has(tsName)) {
      const raw = doc.components.schemas[authoritativeName];
      if (!raw) throw new Error(`schema ${authoritativeName} not found in spec`);
      components.set(tsName, extractObjectSchema(doc, raw, SCHEMA_FIELD_ALLOWLIST[tsName], components));
    }
    return { $ref: tsName };
  }
  if (schema.type === 'array') return { type: 'array', items: extractSchema(doc, schema.items, components) };
  if (schema.type === 'object') return extractObjectSchema(doc, schema, undefined, components);
  return extractScalar(schema);
}

function topLevelRawSchema(doc, schema) {
  if (!schema.$ref) return schema;
  const name = schemaRefName(schema.$ref);
  const raw = doc.components.schemas[name];
  if (!raw) throw new Error(`schema ${name} not found in spec`);
  return raw;
}

function successResponseSchema(op) {
  const code = Object.keys(op.responses).find((status) => status.startsWith('2'));
  if (!code) throw new Error(`no 2xx response defined`);
  return op.responses[code].content['application/json'].schema;
}

function extractOperations(docCache, components) {
  return OPERATIONS.map((operation) => {
    const doc = readFixture(operation.source, docCache);
    const { path: operationPath, method, op } = findOperation(doc, operation.operationId);
    const result = {
      operationId: operation.operationId,
      method,
      path: operationPath,
      requestBuilderName: operation.requestBuilderName,
      requestInterfaceName: operation.requestInterfaceName,
    };
    if (operation.pathExportName) result.pathExportName = operation.pathExportName;
    if (operation.pathBuilderName) {
      result.pathBuilderName = operation.pathBuilderName;
      result.pathParams = operation.pathParams;
    }
    if (operation.requestBody) {
      const raw = topLevelRawSchema(doc, op.requestBody.content['application/json'].schema);
      result.requestBody = {
        tsName: operation.requestBody.tsName,
        schema: extractObjectSchema(
          doc,
          raw,
          operation.requestBody.fieldAllowlist,
          components,
          operation.requestBody.opaqueFields
        ),
      };
    }
    if (operation.response) {
      const raw = topLevelRawSchema(doc, successResponseSchema(op));
      result.response = {
        tsName: operation.response.tsName,
        schema: extractObjectSchema(doc, raw, operation.response.fieldAllowlist, components, operation.response.opaqueFields),
      };
    }
    return result;
  });
}

function buildProvenance() {
  const sources = Object.entries(SOURCES).map(([key, source]) => ({
    operationIds: OPERATIONS.filter((operation) => operation.source === key).map((operation) => operation.operationId),
    ...source,
  }));
  return {
    extractedWith: 'node scripts/openapi/extract-pinned-spec.mjs, reading the vendored openapi/fixtures/*.json (run from cli/)',
    note:
      'After bumping a ref in extract-config.mjs: `npm run refresh:api-client-fixtures` (needs git history for that ref), then `npm run extract:api-client-spec`, then `npm run generate:api-client`; commit pinned-operations.json, the fixtures, and the generated file together.',
    sources,
  };
}

export function extractPinnedSpec() {
  const docCache = new Map();
  const components = new Map();
  const operations = extractOperations(docCache, components);
  const serverDoc = readFixture(SERVER_URL_SOURCE, docCache);
  const serverUrl = serverDoc.servers?.[0]?.url;
  if (!serverUrl) throw new Error('no servers[0].url in the server source document');
  return {
    'x-provenance': buildProvenance(),
    server: { url: serverUrl },
    components: Object.fromEntries(components),
    operations,
  };
}

function main() {
  const spec = extractPinnedSpec();
  fs.writeFileSync(PINNED_PATH, `${JSON.stringify(spec, null, 2)}\n`);
  console.log(`wrote ${path.relative(ROOT, PINNED_PATH)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
