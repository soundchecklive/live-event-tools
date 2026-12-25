#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PINNED_PATH = path.join(ROOT, 'openapi', 'pinned-operations.json');
export const OUTPUT_PATH = path.join(ROOT, 'src', 'generated', 'apiClient.generated.ts');

export function loadPinnedSpec(pinnedPath = PINNED_PATH) {
  return JSON.parse(fs.readFileSync(pinnedPath, 'utf8'));
}

function scalarType(schema) {
  switch (schema.type) {
    case 'string':
      return schema.enum ? schema.enum.map((value) => JSON.stringify(value)).join(' | ') : 'string';
    case 'integer':
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'unknown':
      return 'unknown';
    default:
      throw new Error(`unsupported scalar schema type ${JSON.stringify(schema.type)}`);
  }
}

function typeExpression(schema, components) {
  if (schema.$ref) {
    if (!components[schema.$ref]) throw new Error(`unresolved $ref ${schema.$ref}`);
    return schema.$ref;
  }
  if (schema.type === 'array') {
    const item = typeExpression(schema.items, components);
    return `Array<${item}>`;
  }
  if (schema.type === 'object') {
    return objectLiteral(schema, components);
  }
  const base = scalarType(schema);
  return schema.nullable ? `${base} | null` : base;
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function propertyKey(name) {
  return IDENTIFIER.test(name) ? name : JSON.stringify(name);
}

function objectLiteral(schema, components) {
  const required = new Set(schema.required ?? []);
  const fields = Object.entries(schema.properties ?? {}).map(([name, propSchema]) => {
    const optional = required.has(name) ? '' : '?';
    const type = typeExpression(propSchema, components);
    return `  ${propertyKey(name)}${optional}: ${type};`;
  });
  return `{\n${fields.join('\n')}\n}`;
}

function namedInterface(name, schema, components) {
  const body = objectLiteral(schema, components);
  return `export interface ${name} ${body}\n`;
}

function pathExportsAndExpression(operation) {
  const exports = [];
  let pathExpr = null;
  if (operation.pathExportName) {
    exports.push(`export const ${operation.pathExportName} = ${JSON.stringify(operation.path)};`);
    pathExpr = operation.pathExportName;
  }
  if (operation.pathBuilderName) {
    const params = operation.pathParams ?? [];
    if (params.length !== 1) {
      throw new Error(`${operation.operationId}: pathBuilderName currently only supports exactly one path param`);
    }
    const [param] = params;
    const template = operation.path.replace(`{${param}}`, () => `\${encodeURIComponent(${param})}`);
    exports.push(
      `export function ${operation.pathBuilderName}(${param}: string): string {\n  return \`${template}\`;\n}`
    );
    pathExpr = `${operation.pathBuilderName}(${param})`;
  }
  if (pathExpr === null) throw new Error(`${operation.operationId}: needs pathExportName or pathBuilderName`);
  return { exports, pathExpr };
}

function requestBuilderFor(operation, pathExpr) {
  const pathParams = operation.pathParams ?? [];
  const bodyParam = operation.requestBody ? 'body' : null;
  const fnParams = [
    ...pathParams.map((name) => `${name}: string`),
    ...(bodyParam ? [`${bodyParam}: ${operation.requestBody.tsName}`] : []),
  ];
  const interfaceFields = [`  method: ${JSON.stringify(operation.method)};`, '  path: string;'];
  const returnFields = [`method: ${JSON.stringify(operation.method)}`, `path: ${pathExpr}`];
  if (bodyParam) {
    interfaceFields.push('  body: string;');
    returnFields.push(`body: JSON.stringify(${bodyParam})`);
  }
  return [
    `export interface ${operation.requestInterfaceName} {\n${interfaceFields.join('\n')}\n}`,
    `export function ${operation.requestBuilderName}(${fnParams.join(', ')}): ${operation.requestInterfaceName} {\n  return { ${returnFields.join(', ')} };\n}`,
  ];
}

export function generateSource(spec) {
  const components = {};
  for (const name of Object.keys(spec.components ?? {})) components[name] = true;

  const lines = [];
  const contentHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(spec))
    .digest('hex');

  lines.push('// GENERATED FILE -- DO NOT EDIT BY HAND.');
  lines.push('//');
  lines.push('// To change an operation: edit extract-config.mjs. If you bumped a ref, run');
  lines.push('// `npm run refresh:api-client-fixtures` (needs git history for that ref) to');
  lines.push('// update openapi/fixtures/*.json. Then run `npm run extract:api-client-spec`');
  lines.push('// (offline, reads those fixtures) and `npm run generate:api-client` (turns');
  lines.push('// that into this file). Commit the fixtures, pinned-operations.json, and this');
  lines.push('// file together.');
  lines.push(`// pinned-operations.json sha256: ${contentHash}`);
  lines.push('');

  lines.push(`export const DEFAULT_API_URL = ${JSON.stringify(spec.server.url)};`);
  lines.push('');

  for (const [name, schema] of Object.entries(spec.components ?? {})) {
    lines.push(namedInterface(name, schema, components));
  }

  for (const operation of spec.operations ?? []) {
    lines.push(`// ${operation.operationId}: ${operation.method} ${operation.path}`);
    const { exports: pathExports, pathExpr } = pathExportsAndExpression(operation);
    for (const exportLine of pathExports) lines.push(exportLine);
    if (operation.requestBody) {
      lines.push(namedInterface(operation.requestBody.tsName, operation.requestBody.schema, components));
    }
    for (const builderLine of requestBuilderFor(operation, pathExpr)) lines.push(builderLine);
    if (operation.response) {
      lines.push(namedInterface(operation.response.tsName, operation.response.schema, components));
    }
    lines.push('');
  }

  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

export function writeGenerated(outputPath = OUTPUT_PATH, pinnedPath = PINNED_PATH) {
  const spec = loadPinnedSpec(pinnedPath);
  const source = generateSource(spec);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, source);
  return source;
}

export function checkFresh(outputPath = OUTPUT_PATH, pinnedPath = PINNED_PATH) {
  const spec = loadPinnedSpec(pinnedPath);
  const fresh = generateSource(spec);
  const committed = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : null;
  return { fresh, committed, isFresh: committed === fresh };
}

function main() {
  const check = process.argv.includes('--check');
  if (check) {
    const { isFresh, fresh, committed } = checkFresh();
    if (!isFresh) {
      console.error(
        `${path.relative(ROOT, OUTPUT_PATH)} is out of date with ${path.relative(ROOT, PINNED_PATH)}.\n` +
          'Run `npm run generate:api-client` and commit the result.'
      );
      if (committed === null) console.error('(the generated file does not exist yet)');
      void fresh;
      process.exitCode = 1;
      return;
    }
    console.log(`${path.relative(ROOT, OUTPUT_PATH)} is up to date.`);
    return;
  }
  const source = writeGenerated();
  console.log(`wrote ${path.relative(ROOT, OUTPUT_PATH)} (${source.length} bytes)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
