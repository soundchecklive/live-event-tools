#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { OPERATIONS, SCHEMA_TS_NAMES, SERVER_URL_SOURCE, SOURCES } from './extract-config.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPO_ROOT = path.resolve(ROOT, '..');
export const FIXTURES_DIR = path.join(ROOT, 'openapi', 'fixtures');

function gitShow(ref, file) {
  const text = execFileSync('git', ['show', `${ref}:${file}`], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 128,
  });
  return JSON.parse(text);
}

function findOperation(doc, operationId) {
  for (const [requestPath, pathItem] of Object.entries(doc.paths ?? {})) {
    for (const [method, op] of Object.entries(pathItem)) {
      if (op?.operationId === operationId) return { path: requestPath, method, op };
    }
  }
  throw new Error(`operationId ${operationId} not found in spec`);
}

function schemaRefName(ref) {
  const prefix = '#/components/schemas/';
  if (!ref.startsWith(prefix)) throw new Error(`unsupported $ref shape: ${ref}`);
  return ref.slice(prefix.length);
}

function successResponseSchema(op) {
  const code = Object.keys(op.responses).find((status) => status.startsWith('2'));
  if (!code) throw new Error('no 2xx response defined');
  return op.responses[code].content['application/json'].schema;
}

function buildApiFixture(sourceKey) {
  const source = SOURCES[sourceKey];
  const doc = gitShow(source.ref, source.file);
  const paths = {};
  const topLevelRefNames = new Set();
  for (const operation of OPERATIONS.filter((candidate) => candidate.source === sourceKey)) {
    const { path: requestPath, method, op } = findOperation(doc, operation.operationId);
    paths[requestPath] ??= {};
    paths[requestPath][method] = op;
    const requestSchema = op.requestBody?.content?.['application/json']?.schema;
    if (requestSchema?.$ref) topLevelRefNames.add(schemaRefName(requestSchema.$ref));
    const responseSchema = successResponseSchema(op);
    if (responseSchema?.$ref) topLevelRefNames.add(schemaRefName(responseSchema.$ref));
  }
  const schemas = {};
  for (const name of new Set([...Object.keys(SCHEMA_TS_NAMES), ...topLevelRefNames])) {
    const raw = doc.components?.schemas?.[name];
    if (raw) schemas[name] = raw;
  }
  return { 'x-fixture-ref': source.ref, paths, components: { schemas } };
}

function buildServerFixture(sourceKey) {
  const source = SOURCES[sourceKey];
  const doc = gitShow(source.ref, source.file);
  return { 'x-fixture-ref': source.ref, servers: doc.servers };
}

export function refreshFixtures() {
  fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  const written = [];
  for (const sourceKey of Object.keys(SOURCES)) {
    const fixture = sourceKey === SERVER_URL_SOURCE ? buildServerFixture(sourceKey) : buildApiFixture(sourceKey);
    const fixturePath = path.join(FIXTURES_DIR, `${sourceKey}.json`);
    fs.writeFileSync(fixturePath, `${JSON.stringify(fixture, null, 2)}\n`);
    written.push(fixturePath);
  }
  return written;
}

function main() {
  const written = refreshFixtures();
  for (const file of written) console.log(`wrote ${path.relative(ROOT, file)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
