import { Temporal } from 'temporal-polyfill';

import { parseJsonText } from '../shared/parseBoundary.js';
import type { JsonObject, RawJson } from '../shared/parseBoundaryTypes.js';
import { resolveImportOrgRole } from './roles.js';
import {
  isUefIanaTimeZone,
  uefCurrencyProblem,
  uefDateProblem,
  uefDecimalProblem,
  uefDuplicateActNameProblems,
  uefDuplicateExternalIdProblems,
  uefDuplicateRefProblems,
  uefEmailProblem,
  uefOptionProblem,
  uefStringListProblems,
  UEF_CIVIL_DAY,
  UEF_IMPORT_CHECKED_OPTION_PATHS,
} from './rules.js';
import validateSchema from './generated/validateSchema.standalone.js';
import {
  MAX_VALIDATE_UEF_BYTES,
  UEF_DOCUMENT_ANY_OF,
  UEF_DOCUMENT_COLLECTIONS,
  UEF_DOCUMENT_FIELDS,
  UEF_SCHEMA_VERSION,
} from './version.js';

export type UefValidationSeverity = 'error' | 'warning';
export type UefValidationError = {
  path: string;
  message: string;
  severity: UefValidationSeverity;
};
export type ValidateUefResult = {
  valid: boolean;
  errors: UefValidationError[];
  missing_required: string[];
  schema_version: string;
};

const LOCAL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const PROJECT_ID_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAJOR_VERSION = UEF_SCHEMA_VERSION.split('.')[0];

type Issues = UefValidationError[];

const issue = (path: string, message: string): UefValidationError => ({
  path,
  message,
  severity: 'error',
});

const warning = (path: string, message: string): UefValidationError => ({
  path,
  message,
  severity: 'warning',
});

export function validateUef(input: RawJson): ValidateUefResult {
  const errors: Issues = [];
  const missingRequired = new Set<string>();
  let doc = readDocument(input, errors);
  if (!doc) return finalize(errors, missingRequired);

  if (typeof doc.schema_version === 'string') {
    doc = { ...doc, schema_version: doc.schema_version.trim() };
  }

  const version = doc.schema_version;
  if (
    typeof version === 'string' &&
    !new RegExp(`^${MAJOR_VERSION}\\.\\d+$`).test(version.trim())
  ) {
    errors.push(
      issue(
        'schema_version',
        `schema_version must be "${UEF_SCHEMA_VERSION}" (any later ${MAJOR_VERSION}.x is accepted); UEF 1.0 is no longer imported`
      )
    );
    return finalize(errors, missingRequired);
  }

  if (!validateSchema(doc)) {
    for (const failure of validateSchema.errors ?? []) {
      const path = jsonPointerToPath(failure.instancePath ?? '');
      const params = failure.params ?? {};
      const missing = params.missingProperty;
      const unsupported = params.additionalProperty;
      if (typeof missing === 'string') {
        const missingPath = path ? `${path}.${missing}` : missing;
        missingRequired.add(missingPath);
        errors.push(issue(missingPath, 'is required'));
      } else if (typeof unsupported === 'string') {
        errors.push(
          issue(
            path ? `${path}.${unsupported}` : unsupported,
            `${unsupported} is not a UEF ${UEF_SCHEMA_VERSION} field; import rejects it`
          )
        );
      } else {
        errors.push(issue(path || '$', failure.message ?? 'is invalid'));
      }
    }
    return finalize(errors, missingRequired);
  }

  if (!hasRecords(doc)) {
    errors.push(
      issue(
        '$',
        'The UEF document has no records to import; add members, clients, venues, projects, events or another collection'
      )
    );
    return finalize(errors, missingRequired);
  }

  const refs = indexRefs(doc, errors);
  checkRefs(doc, refs, errors);
  checkOptions(doc, errors);
  checkMemberRoles(doc, errors);
  checkLists(doc, errors);
  checkEmails(doc, errors);
  checkDecimals(doc, errors);
  checkDates(doc, errors);
  checkCurrencies(doc, errors);
  checkAnyOf(doc, errors);
  checkActNames(doc, errors);
  rows(doc.projects).forEach((project, index) =>
    checkProject(project, `projects[${index}]`, errors)
  );
  rows(doc.events).forEach((event, index) => checkEvent(event, `events[${index}]`, errors));
  return finalize(errors, missingRequired);
}

const hasRecords = (doc: JsonObject): boolean =>
  Object.keys(UEF_DOCUMENT_COLLECTIONS).some((key) => rows(doc[key]).length > 0);

function checkMemberRoles(doc: JsonObject, errors: Issues): void {
  rows(doc.members).forEach((member, index) => {
    const role = text(member.role);
    if (role === undefined) return;
    const resolution = resolveImportOrgRole(role);
    if (resolution.kind === 'unknown') {
      errors.push(issue(`members[${index}].role`, resolution.message));
    } else if (resolution.corrected) {
      errors.push(warning(`members[${index}].role`, resolution.message));
    }
  });
}

function checkOptions(doc: JsonObject, errors: Issues): void {
  for (const field of UEF_DOCUMENT_FIELDS) {
    if (!UEF_IMPORT_CHECKED_OPTION_PATHS.has(field.path) || field.options === undefined) continue;
    for (const [value, path] of valuesAt(doc, field.path.split('.'), '')) {
      const problem = uefOptionProblem(value, field.options, path, field.path);
      if (problem !== undefined) errors.push(issue(problem.path, problem.message));
    }
  }
}

function checkLists(doc: JsonObject, errors: Issues): void {
  for (const field of UEF_DOCUMENT_FIELDS) {
    if (field.type !== 'string_list') continue;
    for (const [value, path] of valuesAt(doc, field.path.split('.'), '')) {
      for (const problem of uefStringListProblems(value, path)) {
        errors.push(issue(problem.path, problem.message));
      }
    }
  }
}

function checkEmails(doc: JsonObject, errors: Issues): void {
  for (const field of UEF_DOCUMENT_FIELDS) {
    if (field.type !== 'email') continue;
    for (const [value, path] of valuesAt(doc, field.path.split('.'), '')) {
      const problem = uefEmailProblem(value, path);
      if (problem !== undefined) errors.push(issue(problem.path, problem.message));
    }
  }
}

function checkDecimals(doc: JsonObject, errors: Issues): void {
  for (const field of UEF_DOCUMENT_FIELDS) {
    if (field.type !== 'decimal') continue;
    for (const [value, path] of valuesAt(doc, field.path.split('.'), '')) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      const problem = uefDecimalProblem(field.path, value, path);
      if (problem !== undefined) errors.push(issue(problem.path, problem.message));
    }
  }
}

function checkDates(doc: JsonObject, errors: Issues): void {
  for (const field of UEF_DOCUMENT_FIELDS) {
    if (field.type !== 'date') continue;
    for (const [value, path] of valuesAt(doc, field.path.split('.'), '')) {
      const problem = uefDateProblem(value, path);
      if (problem !== undefined) errors.push(issue(problem.path, problem.message));
    }
  }
}

function checkCurrencies(doc: JsonObject, errors: Issues): void {
  for (const field of UEF_DOCUMENT_FIELDS) {
    if (!field.path.endsWith('.currency')) continue;
    for (const [value, path] of valuesAt(doc, field.path.split('.'), '')) {
      if (typeof value !== 'string') continue;
      const problem = uefCurrencyProblem(value, path);
      if (problem !== undefined) errors.push(issue(problem.path, problem.message));
    }
  }
}

function checkAnyOf(doc: JsonObject, errors: Issues): void {
  for (const group of UEF_DOCUMENT_ANY_OF) {
    for (const [row, path] of valuesAt(doc, group.parent.split('.'), '')) {
      if (!isPlainObject(row)) continue;
      if (group.keys.every((key) => text(row[key]) === undefined)) {
        errors.push(issue(path, `needs a non-blank ${group.keys.join(' or ')}`));
      }
    }
  }
}

function checkActNames(doc: JsonObject, errors: Issues): void {
  const names = rows(doc.acts).map((act) => text(act.name));
  for (const problem of uefDuplicateActNameProblems(names, '')) {
    errors.push(issue(problem.path, problem.message));
  }
}

function checkProject(project: JsonObject, path: string, errors: Issues): void {
  const start = text(project.start_date);
  const end = text(project.end_date);
  if (start === undefined || end === undefined) return;
  if (!UEF_CIVIL_DAY.safeParse(start).success || !UEF_CIVIL_DAY.safeParse(end).success) return;
  if (end < start) errors.push(issue(`${path}.end_date`, 'is before start_date'));
}

function isEventTime(value: string, allowDate: boolean): boolean {
  if (allowDate && UEF_CIVIL_DAY.safeParse(value).success) return true;
  try {
    Temporal.Instant.from(value);
    return true;
  } catch {
    if (!/^\d{4}-\d{2}-\d{2}[T ]/.test(value)) return false;
  }
  try {
    Temporal.PlainDateTime.from(value);
    return true;
  } catch {
    return false;
  }
}

function checkEventValues(event: JsonObject, path: string, errors: Issues): void {
  rows(event.ledger_items).forEach((line, index) => {
    const linePath = `${path}.ledger_items[${index}]`;
    const type = text(line.type)?.toUpperCase();
    if (
      text(line.status)?.toUpperCase() === 'PAID' &&
      (type === 'PAYABLE' || type === 'RECEIVABLE')
    ) {
      errors.push(
        issue(
          `${linePath}.status`,
          'a payable or receivable is marked paid by recording its payment in Soundcheck, not on import'
        )
      );
    }
  });
  const timezone = rawText(event.timezone);
  if (timezone !== undefined && !isUefIanaTimeZone(timezone)) {
    errors.push(issue(`${path}.timezone`, 'must be a valid IANA timezone'));
  }
  for (const key of ['start_time', 'end_time']) {
    const value = text(event[key]);
    if (value !== undefined && !isEventTime(value, false)) {
      errors.push(issue(`${path}.${key}`, 'must be a valid timestamp or local date-time'));
    }
  }
  rows(event.shifts).forEach((shift, index) => {
    const shiftPath = `${path}.shifts[${index}]`;
    validateCallTimes(shift, shiftPath, errors);
    rows(shift.days).forEach((day, dayIndex) =>
      validateCallTimes(day, `${shiftPath}.days[${dayIndex}]`, errors)
    );
  });
}

function validateCallTimes(row: JsonObject, path: string, errors: Issues): void {
  for (const key of ['call_start', 'call_end']) {
    const value = text(row[key]);
    if (value !== undefined && !isEventTime(value, true)) {
      errors.push(
        issue(`${path}.${key}`, 'must be a valid civil date, timestamp or local date-time')
      );
    }
  }
}

function readDocument(input: RawJson, errors: Issues): JsonObject | undefined {
  let value: RawJson = input;
  if (typeof input === 'string') {
    if (new TextEncoder().encode(input).length > MAX_VALIDATE_UEF_BYTES) {
      errors.push(issue('$', `UEF JSON string exceeds ${MAX_VALIDATE_UEF_BYTES} bytes`));
      return undefined;
    }
    try {
      value = parseJsonText(input);
    } catch {
      errors.push(issue('$', 'Invalid JSON string'));
      return undefined;
    }
  }
  if (!isPlainObject(value)) {
    errors.push(issue('$', 'UEF document must be a JSON object'));
    return undefined;
  }
  const serialized = serializeDocument(value);
  if (serialized === undefined) {
    errors.push(issue('$', 'UEF document cannot be serialized as JSON'));
    return undefined;
  }
  if (new TextEncoder().encode(serialized).length > MAX_VALIDATE_UEF_BYTES) {
    errors.push(issue('$', `UEF document exceeds ${MAX_VALIDATE_UEF_BYTES} bytes`));
    return undefined;
  }
  return value;
}

function jsonPointerToPath(pointer: string): string {
  return pointer
    .split('/')
    .slice(1)
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce(
      (path, segment) =>
        /^\d+$/.test(segment) ? `${path}[${segment}]` : path ? `${path}.${segment}` : segment,
      ''
    );
}

const rows = (value: RawJson): JsonObject[] =>
  Array.isArray(value) ? value.filter(isPlainObject) : [];

const text = (value: RawJson): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const rawText = (value: RawJson): string | undefined =>
  typeof value === 'string' ? value : undefined;

function indexRefs(doc: JsonObject, errors: Issues): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const key of Object.keys(UEF_DOCUMENT_COLLECTIONS)) {
    const refs = new Set<string>();
    const refNames: (string | undefined)[] = [];
    const externalIds: (string | undefined)[] = [];
    rows(doc[key]).forEach((row) => {
      const ref = text(row.ref);
      refNames.push(ref);
      if (ref !== undefined) refs.add(ref);
      externalIds.push(text(row.external_id));
    });
    for (const problem of uefDuplicateRefProblems(refNames, key, '')) {
      errors.push(issue(problem.path, problem.message));
    }
    for (const problem of uefDuplicateExternalIdProblems(externalIds, key, '')) {
      errors.push(issue(problem.path, problem.message));
    }
    index.set(key, refs);
  }
  return index;
}

function valuesAt(value: RawJson, segments: readonly string[], path: string): [RawJson, string][] {
  const [head, ...rest] = segments;
  if (head === undefined) return [[value, path]];
  if (!isPlainObject(value)) return [];
  if (head.endsWith('[]')) {
    const name = head.slice(0, -2);
    return rows(value[name]).flatMap((entry, index) =>
      valuesAt(entry, rest, path ? `${path}.${name}[${index}]` : `${name}[${index}]`)
    );
  }
  const next = value[head];
  return next === undefined ? [] : valuesAt(next, rest, path ? `${path}.${head}` : head);
}

function checkRefs(doc: JsonObject, index: Map<string, Set<string>>, errors: Issues): void {
  for (const field of UEF_DOCUMENT_FIELDS) {
    if (field.refers_to === undefined) continue;
    const refs = index.get(field.refers_to) ?? new Set<string>();
    for (const [value, path] of valuesAt(doc, field.path.split('.'), '')) {
      const entries = Array.isArray(value) ? value : [value];
      for (const entry of entries) {
        const name = text(entry);
        if (name === undefined) {
          if (!Array.isArray(value)) errors.push(issue(path, 'must not be blank'));
          continue;
        }
        if (!refs.has(name)) {
          errors.push(issue(path, `names ${name}, which is not a ref in ${field.refers_to}`));
        }
      }
    }
  }
}

const TEMPLATE_SECTION_TYPES = new Set(['general', 'break']);

function checkTemplateTiming(event: JsonObject, path: string, errors: Issues): void {
  const timing = rows([event.template_timing])[0];
  if (timing !== undefined) {
    const clock = text(timing.start_clock);
    if (clock !== undefined && !LOCAL_TIME.test(clock)) {
      errors.push(issue(`${path}.template_timing.start_clock`, 'must be a 24-hour HH:MM time'));
    }
    rows(timing.sections).forEach((section, index) => {
      const kind = text(section.item_type);
      if (kind !== undefined && !TEMPLATE_SECTION_TYPES.has(kind)) {
        errors.push(
          issue(`${path}.template_timing.sections[${index}].item_type`, 'must be general or break')
        );
      }
    });
  }
  if (event.event_date !== undefined) return;
  if (timing === undefined) {
    errors.push(issue(`${path}.event_date`, 'is required unless template_timing is given'));
  } else if (text(event.status)?.toUpperCase() !== 'TEMPLATE') {
    errors.push(
      issue(`${path}.event_date`, 'is required unless the gig is a TEMPLATE with template_timing')
    );
  }
}

function checkEvent(event: JsonObject, path: string, errors: Issues): void {
  checkEventValues(event, path, errors);
  if (event.venue_ref !== undefined && event.venue !== undefined) {
    errors.push(issue(`${path}.venue`, 'use venue_ref or an inline venue, not both'));
  }
  if (event.client_ref !== undefined && event.client !== undefined) {
    errors.push(issue(`${path}.client`, 'use client_ref or an inline client, not both'));
  }
  const project = text(event.project_ref);
  const projectId = text(event.project_id);
  if (projectId !== undefined && !PROJECT_ID_UUID.test(projectId)) {
    errors.push(issue(`${path}.project_id`, 'must be a UUID'));
  }
  if (project !== undefined && projectId !== undefined) {
    errors.push(issue(`${path}.project_id`, 'use project_ref or project_id, not both'));
  }
  checkTemplateTiming(event, path, errors);
  const first = text(event.event_date);
  const last = text(event.end_date) ?? first;
  if (first === undefined || last === undefined) return;
  if (!UEF_CIVIL_DAY.safeParse(first).success || !UEF_CIVIL_DAY.safeParse(last).success) return;
  if (last < first) errors.push(issue(`${path}.end_date`, 'is before event_date'));
  if (last > first) {
    for (const key of ['start_time', 'end_time']) {
      if (event[key] !== undefined) {
        errors.push(
          issue(`${path}.${key}`, 'a multi-day gig carries dates only; give times on its days')
        );
      }
    }
  }
  const affiliated = Array.isArray(event.affiliated_project_refs)
    ? event.affiliated_project_refs.map(text)
    : [];
  if (project !== undefined && affiliated.includes(project)) {
    errors.push(issue(`${path}.affiliated_project_refs`, "repeats the gig's own project_ref"));
  }
  const seen = new Set<string>();
  rows(event.days).forEach((day, dayIndex) => {
    const dayPath = `${path}.days[${dayIndex}]`;
    const date = text(day.date);
    if (date !== undefined) {
      if (seen.has(date)) errors.push(issue(`${dayPath}.date`, 'repeats another day'));
      seen.add(date);
      if (date < first || date > last) {
        errors.push(issue(`${dayPath}.date`, "is outside the gig's dates"));
      }
    }
    rows(day.run_of_show).forEach((cue, cueIndex) => {
      for (const key of ['start', 'end']) {
        const value = text(cue[key]);
        if (value !== undefined && !LOCAL_TIME.test(value)) {
          errors.push(
            issue(`${dayPath}.run_of_show[${cueIndex}].${key}`, 'must be a 24-hour HH:MM time')
          );
        }
      }
    });
  });
}

function serializeDocument(input: JsonObject): string | undefined {
  try {
    return JSON.stringify(input);
  } catch {
    return undefined;
  }
}

function finalize(errors: UefValidationError[], missingRequired: Set<string>): ValidateUefResult {
  const hasError = errors.some((entry) => entry.severity === 'error');
  const missing = [...missingRequired].sort();
  return {
    valid: !hasError && missing.length === 0,
    errors,
    missing_required: missing,
    schema_version: UEF_SCHEMA_VERSION,
  };
}

function isPlainObject(value: RawJson): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
