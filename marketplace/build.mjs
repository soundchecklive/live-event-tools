import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { UEF_DOCUMENT_COLLECTIONS, UEF_DOCUMENT_FIELDS, UEF_SCHEMA_VERSION } from '@soundchecklive/uef';
import { marketplace, program } from './program.mjs';

const source = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const data = {
  format: 'uef-marketplace/v1',
  version: UEF_SCHEMA_VERSION,
  labels: Object.fromEntries(Object.entries(UEF_DOCUMENT_COLLECTIONS).map(([id, v]) => [id, v.label])),
  fields: UEF_DOCUMENT_FIELDS,
  program,
  listings: marketplace().map(({ tested, ...entry }) => ({ ...entry, example: tested?.example })),
};
// Include the CLI validator in the same offline file. Hash the final bytes, including notices.
const notices = ['../NOTICE', '../LICENSE', ...['zod', 'temporal-polyfill', 'temporal-utils', 'temporal-spec']
  .map(name => '../node_modules/' + name + '/LICENSE')].map(path => path + '\n' + source(path)).join('\n');
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('viewer.mjs', import.meta.url))],
  platform: 'browser', target: 'es2022', bundle: true, minify: true, write: false,
  banner: { js: '/*!\n' + notices.replaceAll('*/', '* /') + '\n*/' },
});
const js = bundle.outputFiles[0].text.replaceAll('\r\n', '\n');
if (/<\/script/i.test(js)) throw new Error('Unexpected closing script tag in marketplace bundle');
const hash = createHash('sha256').update(js).digest('base64');
const html = source('viewer.html')
  .replace('SCRIPT_HASH', hash)
  .replace('CATALOG_VERSION', data.version)
  .replace('CATALOG_ICON', () => data.listings.find(entry => entry.tool.id === 'soundcheck')?.brand?.logo ?? 'data:,')
  .replace('/* STYLE */', () => source('viewer.css'))
  .replace('/* MODULE */', () => js)
  .replace('CATALOG_DATA', () => JSON.stringify(data).replaceAll('<', '\\u003c'));
const output = new URL('../dist/', import.meta.url);
mkdirSync(output, { recursive: true });
writeFileSync(new URL('uef-marketplace.json', output), JSON.stringify(data, null, 2) + '\n');
writeFileSync(new URL('uef-marketplace.html', output), html);
console.log('Built HTML and JSON in dist/ with ' + data.listings.length + ' listings and ' + data.fields.length + ' fields');
