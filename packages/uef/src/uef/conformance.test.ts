import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseJsonText } from '../shared/parseBoundary.js';
import type { RawJson } from '../shared/parseBoundaryTypes.js';
import { validateUef } from './validate.js';

const CORPUS_PATH = join(import.meta.dirname, '../../conformance/uef-documents.json');

const CorpusRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  accept: z.boolean(),
  gaps: z.array(z.string()),
  document: z.custom<RawJson>(),
});

type CorpusRow = z.infer<typeof CorpusRowSchema>;

const CORPUS_ROWS: CorpusRow[] = z
  .array(CorpusRowSchema)
  .parse(parseJsonText(readFileSync(CORPUS_PATH, 'utf8')));

const validatorAccepts = (document: RawJson): boolean => validateUef(document).valid;

describe('UEF 2.0 conformance corpus through check_import_file', () => {
  it.each(CORPUS_ROWS)('$id: $title', (row) => {
    expect(validatorAccepts(row.document)).toBe(row.accept);
  });
});
