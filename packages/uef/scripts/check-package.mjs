import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'uef-package-'));
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const pkg = json(join(root, 'package.json'));

function run(dir, ...args) {
  execFileSync(process.execPath, args, { cwd: dir, stdio: 'inherit' });
}

function npm(dir, ...args) {
  run(dir, process.env.npm_execpath, '--workspaces=false', ...args);
}

try {
  npm(root, 'pack', '--pack-destination', temp, '--silent');
  const archive = join(temp, `soundchecklive-uef-${pkg.version}.tgz`);
  writeFileSync(join(temp, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  npm(temp, 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', archive);

  const installed = join(temp, 'node_modules', pkg.name);
  assert.equal(json(join(installed, 'package.json')).version, pkg.version);
  for (const file of ['LICENSE', 'NOTICE']) {
    assert.deepEqual(readFileSync(join(installed, file)), readFileSync(join(root, '../..', file)));
  }

  const sources = readdirSync(join(root, 'src'), { recursive: true }).filter(
    (name) => name.endsWith('.ts') && !name.endsWith('.test.ts')
  );
  const expected = sources.flatMap((name) => {
    const stem = name.replace(/(\.d)?\.ts$/, '');
    return [stem + '.js', stem + '.d.ts'];
  });
  const filesInDist = readdirSync(join(installed, 'dist'), { recursive: true, withFileTypes: true })
    .filter((file) => !file.isDirectory())
    .map((file) =>
      relative(join(installed, 'dist'), join(file.parentPath ?? file.path, file.name))
    );
  assert.deepEqual(filesInDist.sort(), expected.sort(), 'Unexpected or missing runtime files');

  const consumer = join(temp, 'consumer.mts');
  writeFileSync(
    consumer,
    `
    import { getUefExamples, getUefSchemaPackage, validateUef, type ValidateUefResult } from '@soundchecklive/uef';
    export { validateUef };
    export const example: ValidateUefResult = validateUef(getUefExamples()[0]);
    export const schemaVersion: string = getUefSchemaPackage().schema_version;
  `
  );
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  run(temp, tsc, '--strict', '--module', 'NodeNext', '--target', 'ES2022', consumer);
  const { validateUef, example, schemaVersion } = await import(
    pathToFileURL(join(temp, 'consumer.mjs'))
  );
  assert.equal(example.valid, true);
  assert.equal(schemaVersion, '2.0');

  const cases = json(join(installed, 'conformance/uef-documents.json'));
  assert.deepEqual(cases, json(join(root, 'conformance/uef-documents.json')));
  for (const row of cases) {
    const result = validateUef(row.document);
    assert.equal(result.valid, row.accept, row.id);
    assert.deepEqual(validateUef(JSON.stringify(row.document)), result, row.id);
    if (row.error_path) {
      assert.ok(
        result.errors.some((e) => e.path === row.error_path && e.severity === 'error'),
        row.id
      );
    }
  }
  const archetypes = join(installed, 'conformance/archetypes');
  const files = readdirSync(archetypes).filter((file) => file.endsWith('.json'));
  assert.equal(files.length, 9);
  for (const file of files)
    assert.equal(validateUef(json(join(archetypes, file))).valid, true, file);
  console.log(
    `${pkg.name}@${pkg.version} passed a clean install, typecheck and ${cases.length + files.length} document checks`
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}
