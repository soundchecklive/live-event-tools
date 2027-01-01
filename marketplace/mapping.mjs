import { Temporal } from 'temporal-polyfill';
import { z } from 'zod';
import { isUefIanaTimeZone, UEF_SCHEMA_VERSION, validateUef } from '@soundchecklive/uef';

const forbidden = /^(?:constructor|prototype|__proto__|authorization|cookie|password|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token)$/i;
export const sourceField = z.string().max(128).regex(/^[A-Za-z_][\w-]*(?:\[\])?(?:\.[A-Za-z_][\w-]*(?:\[\])?){0,5}$/)
  .refine(path => path.replaceAll('[]', '').split('.').every(key => !forbidden.test(key)));
const field = sourceField.refine(path => !path.includes('[]'));
export const locationPaths = z.tuple([field, field]).refine(([first, second]) => first !== second);
export const timedFields = z.strictObject({
  external_id: field,
  title: field,
  start_time: field,
  end_time: field,
  timezone: field,
  location_name: field.optional(),
  location: field.or(locationPaths).optional(),
});
const record = z.record(z.string(), z.unknown());
const proposal = z.strictObject({
  id: z.string(),
  fields: timedFields,
  cases: z.array(z.union([
    z.strictObject({ input: record, expected: record }),
    z.strictObject({ input: record, refused: z.string().min(1) }),
  ])).min(4).max(50),
});

function read(row, path) {
  if (path === undefined) return undefined;
  if (Array.isArray(path)) {
    const first = read(row, path[0]);
    return first == null || first === '' ? read(row, path[1]) : first;
  }
  let value = row;
  for (const key of path.split('.')) {
    if (value == null || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return typeof value === 'string' ? value.trim() : value;
}

function instant(value) {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return undefined;
  try {
    return Temporal.Instant.from(value);
  } catch {
    return undefined;
  }
}

const populated = value => typeof value === 'string' && value !== '';
const iso = value => value.toString({ fractionalSecondDigits: 3 });

function convert(mapping, row) {
  const get = key => read(row, mapping.fields[key]);
  const id = get('external_id');
  const title = get('title');
  if (!populated(id)) return { refused: 'external_id' };
  if (!populated(title)) return { refused: 'title' };
  const start = instant(get('start_time'));
  if (!start) return { refused: 'start_time' };
  const rawEnd = get('end_time');
  const end = instant(rawEnd);
  if (rawEnd != null && (!end || Temporal.Instant.compare(end, start) < 0)) return { refused: 'end_time' };
  const zone = get('timezone');
  if (zone != null && (!populated(zone) || !isUefIanaTimeZone(zone))) return { refused: 'timezone' };
  const day = start.toZonedDateTimeISO(zone ?? 'UTC').toPlainDate();
  const last = end?.toZonedDateTimeISO(zone ?? 'UTC').toPlainDateTime().subtract({ hours: 6 }).toPlainDate();
  const event = { external_id: id, title, event_date: day.toString(), status: 'Tentative' };
  if (last && Temporal.PlainDate.compare(last, day) > 0) {
    event.end_date = last.toString();
  } else {
    event.start_time = iso(start);
    if (end) event.end_time = iso(end);
  }
  if (zone) event.timezone = zone;
  for (const key of ['location_name', 'location']) {
    const value = get(key);
    if (value != null && !populated(value)) return { refused: key };
    if (value) event[key] = value;
  }
  return { expected: event };
}

function document(mapping, events) {
  if (new Set(events.map(e => e.external_id)).size !== events.length) {
    throw new Error('Duplicate external_id in event batch');
  }
  const doc = {
    schema_version: UEF_SCHEMA_VERSION,
    source: { type: 'INGESTION', name: mapping.id },
    events,
  };
  const result = validateUef(doc);
  if (!result.valid) throw new Error('UEF validation failed at ' + result.errors.map(e => e.path).join(', '));
  return doc;
}

export function preview(mapping, rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('Expected a nonempty array of events');
  const events = rows.map((row, i) => {
    const result = convert(mapping, row);
    if (result.refused) throw new Error('Row ' + (i + 1) + ' refused at ' + result.refused);
    return result.expected;
  });
  return document(mapping, events);
}

function checkSample(row, paths, prefix = '') {
  for (const [key, value] of Object.entries(row)) {
    const path = prefix + key;
    if (key.includes('.') || forbidden.test(key)) throw new Error('Unsafe sample field');
    if (value && typeof value === 'object' && !Array.isArray(value) && paths.some(p => p.startsWith(path + '.'))) {
      checkSample(value, paths, path + '.');
    } else if (!paths.includes(path) || (value !== null && typeof value !== 'string')) {
      throw new Error('Samples can only contain mapped string fields or null');
    }
  }
}

// The profile produces either one refused field or a flat event of scalar values.
// Compare the complete key set as well as each value, independent of JSON key order.
function matchesOutcome(actual, expected) {
  if (actual.refused) return actual.refused === expected.refused;
  const event = expected.expected;
  const entries = Object.entries(actual.expected);
  return event && entries.length === Object.keys(event).length &&
    entries.every(([key, value]) => Object.hasOwn(event, key) && event[key] === value);
}

export function checkMapping(input) {
  const parsed = proposal.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error('Invalid mapping at ' + (issue.path.join('.') || 'root') + ' (' + issue.code + ')');
  }
  const mapping = parsed.data;
  const paths = Object.values(mapping.fields);
  const primary = paths.map(path => Array.isArray(path) ? path[0] : path);
  if (new Set(primary).size !== paths.length) throw new Error('Each field needs its own source path');
  const events = [];
  const coverage = new Set();
  for (const [i, { input: row, ...outcome }] of mapping.cases.entries()) {
    checkSample(row, paths.flat());
    const result = convert(mapping, row);
    if (!matchesOutcome(result, outcome)) throw new Error('Case ' + (i + 1) + ' differs from its expected outcome');
    if (result.refused) {
      coverage.add('refused');
      continue;
    }
    const event = result.expected;
    events.push(event);
    if (event.end_date) coverage.add('multi-day');
    else if (event.timezone) coverage.add('zoned');
    else coverage.add('no-zone');
  }
  for (const required of ['zoned', 'multi-day', 'no-zone', 'refused']) {
    if (!coverage.has(required)) throw new Error('Missing case for ' + required);
  }
  return { mapping, example: document(mapping, events) };
}
