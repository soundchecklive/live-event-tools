import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseJsonText } from '../shared/parseBoundary.js';
import { validateUef } from './validate.js';
import { UEF_SCHEMA_VERSION } from './version.js';

const ARCHETYPE_DIR = join(import.meta.dirname, '../../conformance/archetypes');

const EXPECTED_ARCHETYPE_FILES = [
  'corporate-planner.json',
  'dj.json',
  'festival-organizer.json',
  'house-of-worship.json',
  'production-company.json',
  'rental-house.json',
  'touring-artist.json',
  'venue.json',
  'wedding-band.json',
];

const ARCHETYPE_FILES = readdirSync(ARCHETYPE_DIR)
  .filter((file) => file.endsWith('.json'))
  .sort();

describe('business archetype UEF 2.0 documents through check_import_file', () => {
  it('ships exactly one document per business archetype', () => {
    expect(ARCHETYPE_FILES).toEqual(EXPECTED_ARCHETYPE_FILES);
  });

  it.each(EXPECTED_ARCHETYPE_FILES)('%s is valid with no errors or missing fields', (file) => {
    const document = parseJsonText(readFileSync(join(ARCHETYPE_DIR, file), 'utf8'));
    expect(validateUef(document)).toEqual({
      valid: true,
      errors: [],
      missing_required: [],
      schema_version: UEF_SCHEMA_VERSION,
    });
  });
});
