import { Ajv2020 as Ajv } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';

import { parseJsonObject } from '../shared/parseBoundary.js';
import type { JsonObject, RawJson } from '../shared/parseBoundaryTypes.js';
import { getUefExamples } from './examples.js';
import { getUefJsonSchema } from './schema.js';
import { validateUef } from './validate.js';
import { UEF_DOCUMENT_COLLECTIONS, UEF_DOCUMENT_FIELDS } from './version.js';

const ajv = new Ajv({ allErrors: true, strict: false });
const registerFormats =
  typeof addFormats === 'function' ? addFormats : addFormats.default;
registerFormats(ajv);
const compiledSchema = ajv.compile(getUefJsonSchema());
const validateSchema = (doc: JsonObject): { valid: boolean } => ({
  valid: compiledSchema(doc) === true,
});

const gig = (title: string, event_date: string): JsonObject => ({
  schema_version: '2.0',
  events: [{ title, event_date }],
});

describe('published UEF 2.0 schema: required gig constraints', () => {
  it.each([
    { title: '', event_date: '2026-02-28', valid: false },
    { title: ' \t\n ', event_date: '2026-02-28', valid: false },
    { title: 'Show', event_date: '2026-02-30', valid: false },
    { title: 'Show', event_date: '1900-02-29', valid: false },
    { title: 'Show', event_date: '2026-04-31', valid: false },
    { title: 'Show', event_date: '2026-13-10', valid: false },
    { title: 'Show', event_date: '2026-2-28', valid: false },
    { title: 'Show', event_date: '2026-02-28T12:00:00Z', valid: false },
    { title: 'Show', event_date: '2026-02-28', valid: true },
    { title: ' Show ', event_date: '2024-02-29', valid: true },
    { title: 'Show', event_date: '2000-02-29', valid: true },
    { title: 'Show', event_date: '0400-02-29', valid: true },
  ])('agrees with check_import_file for "$title" / $event_date', ({ title, event_date, valid }) => {
    expect(validateSchema(gig(title, event_date)).valid).toBe(valid);
    expect(validateUef(gig(title, event_date)).valid).toBe(valid);
  });

  it('enforces month-end dates across a Gregorian 400-year cycle without format assertions', () => {
    const daysIn = (year: number, month: number): number =>
      [
        31,
        year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28,
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
      ][month - 1] ?? 0;
    for (let year = 2000; year < 2400; year += 1) {
      for (let month = 1; month <= 12; month += 1) {
        for (let day = 28; day <= 31; day += 1) {
          const date = `${year}-${String(month).padStart(2, '0')}-${day}`;
          expect(validateSchema(gig('Show', date)).valid, date).toBe(day <= daysIn(year, month));
        }
      }
    }
  });

  it.each(getUefExamples())('accepts each published example', (document) => {
    expect(validateSchema(document).valid).toBe(true);
  });
});

function nodeAt(schema: JsonObject, fieldPath: string): JsonObject | undefined {
  let node: JsonObject | undefined = schema;
  for (const segment of fieldPath.split('.')) {
    const name = segment.replace(/\[\]$/, '');
    const property: RawJson = parseJsonObject(node?.properties)?.[name];
    const child = parseJsonObject(property);
    node = segment.endsWith('[]') ? parseJsonObject(child?.items) : child;
  }
  return node;
}

describe('published UEF 2.0 schema: generated from the registry', () => {
  const schema = getUefJsonSchema();

  it('returns a fresh copy on every call', () => {
    const first = getUefJsonSchema();
    first.title = 'changed';
    expect(getUefJsonSchema().title).not.toBe('changed');
  });

  it('declares every registry collection as a closed list of rows', () => {
    for (const key of Object.keys(UEF_DOCUMENT_COLLECTIONS)) {
      const collection = nodeAt(schema, `${key}[]`);
      expect(collection?.type, key).toBe('object');
      expect(collection?.additionalProperties, key).toBe(false);
    }
  });

  it.each(UEF_DOCUMENT_FIELDS.map((field) => [field.path, field] as const))(
    'carries %s with its required flag',
    (path, field) => {
      expect(nodeAt(schema, path), path).toBeDefined();
      const parent = path.slice(0, path.lastIndexOf('.'));
      const leaf = path.slice(path.lastIndexOf('.') + 1);
      const required = nodeAt(schema, parent)?.required;
      expect(Array.isArray(required) && required.includes(leaf), path).toBe(
        field.required === true
      );
    }
  );

  it('describes each ref with the collection it points into', () => {
    for (const field of UEF_DOCUMENT_FIELDS.filter((entry) => entry.refers_to)) {
      expect(String(nodeAt(schema, field.path)?.description), field.path).toContain(
        `${field.refers_to}[]`
      );
    }
  });
});
