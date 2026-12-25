import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const srcDir = join(root, '../src/uef/generated');
const outDir = join(root, '../dist/uef/generated');

mkdirSync(outDir, { recursive: true });
copyFileSync(
  join(srcDir, 'validateSchema.standalone.js'),
  join(outDir, 'validateSchema.standalone.js')
);
copyFileSync(
  join(srcDir, 'validateSchema.standalone.d.ts'),
  join(outDir, 'validateSchema.standalone.d.ts')
);
