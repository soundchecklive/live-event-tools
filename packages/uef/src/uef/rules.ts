import { Temporal } from 'temporal-polyfill';
import { z } from 'zod';

import type { JsonObject, RawJson } from '../shared/parseBoundaryTypes.js';
import { isJsonObject } from '../shared/parseBoundary.js';
import {
  UEF_OPTION_ALIASES,
  UEF_OPTION_ALIASES_ON_CREATE,
  UEF_OPTION_WORD_SEPARATORS,
} from './generated/ontology.js';

export interface UefRuleProblem {
  path: string;
  message: string;
}

export interface UefOptionAlias {
  value: string;
  onCreateOnly: boolean;
}

function optionWord(text: string): string {
  return text.toUpperCase().replace(UEF_OPTION_WORD_SEPARATORS, ' ').trim();
}

export function uefOptionAlias(fieldPath: string, text: string): UefOptionAlias | undefined {
  const word = optionWord(text);
  const value = UEF_OPTION_ALIASES[fieldPath]?.[word];
  if (value !== undefined) return { value, onCreateOnly: false };
  const onCreate = UEF_OPTION_ALIASES_ON_CREATE[fieldPath]?.[word];
  return onCreate === undefined ? undefined : { value: onCreate, onCreateOnly: true };
}

export const UEF_MONEY_PATTERN = /^\d+(\.\d{1,2})?$/;
export const UEF_CURRENCY_PATTERN = /^[A-Z]{3}$/;
export const UEF_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;
export const UEF_CIVIL_DAY = z.string().date();
export const UEF_MAX_AMOUNT = 1e10;
export const UEF_LEDGER_OCCURRENCE_KEY_PREFIX = 'uef:occurrence:';

export function isReservedLedgerReference(reference: string): boolean {
  return reference.trim().startsWith(UEF_LEDGER_OCCURRENCE_KEY_PREFIX);
}

export const UEF_IMPORT_CHECKED_OPTION_PATHS: ReadonlySet<string> = new Set([
  'projects[].status',
  'events[].status',
  'events[].shifts[].fee_type',
  'events[].shifts[].crew[].rate_type',
  'events[].shifts[].crew[].status',
  'members[].status',
  'events[].ledger_items[].type',
  'events[].ledger_items[].status',
  'events[].guest_list[].pass_type',
  'events[].guest_list[].role',
  'events[].guest_list[].rsvp_status',
  'events[].guest_sources[].provider',
  'events[].holds[].kind',
  'vehicles[].ownership',
  'crew_fields[].type',
  'onboarding_flows[].steps[].type',
  'availability_requests[].request_mode',
  'availability_requests[].status',
  'availability_requests[].recipients[].status',
  'availability_requests[].recipients[].days[].status',
  'forms[].purpose',
  'forms[].items[].kind',
  'forms[].items[].type',
  'forms[].items[].party',
  'knowledge_sections[].key',
  'events[].transports[].kind',
  'events[].transports[].payer',
  'events[].hotel_stays[].guests[].nights[].payer',
  'projects[].trips[].buyouts[].category',
  'events[].key_times[].kind',
  'label_groups[].selection',
  'offerings[].category',
  'offerings[].unit',
  'checklist_templates[].phases[].kind',
  'run_of_show_templates[].sections[].segment_kind',
  'run_of_show_templates[].sections[].booking_state',
  'run_of_show_templates[].sections[].cues[].item_type',
  'run_of_show_templates[].sections[].cues[].timing_mode',
  'run_of_show_templates[].sections[].cues[].playback_source',
  'run_of_show_templates[].sections[].cues[].linked_to_previous',
  'run_of_show_templates[].cues[].item_type',
  'run_of_show_templates[].cues[].timing_mode',
  'run_of_show_templates[].cues[].playback_source',
  'events[].checklist[].kind',
  'events[].checklist[].tasks[].status',
  'leads[].status',
  'projects[].deal_defaults.org_side',
  'projects[].deal_defaults.installments[].due_rule',
  'events[].deal.deal_type',
  'events[].deal.org_side',
  'events[].deal.split_basis',
  'events[].deal.installments[].due_rule',
]);

const trimmedText = (value: RawJson): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

export function isUefIanaTimeZone(raw: string): boolean {
  try {
    const zoneId = Temporal.Now.instant().toZonedDateTimeISO(raw).timeZoneId;
    return !/^[+-]/.test(zoneId);
  } catch {
    return false;
  }
}

export function uefOptionProblem(
  value: RawJson,
  options: readonly string[],
  path: string,
  fieldPath?: string
): UefRuleProblem | undefined {
  const option = trimmedText(value);
  if (option === undefined) return undefined;
  const wanted = option.toUpperCase();
  if (options.some((entry) => entry.toUpperCase() === wanted)) return undefined;
  if (fieldPath !== undefined && uefOptionAlias(fieldPath, option) !== undefined) return undefined;
  return { path, message: `${option} is not one of ${options.join(', ')}` };
}

export function uefStringListProblems(value: RawJson, path: string): UefRuleProblem[] {
  if (!Array.isArray(value)) {
    return [{ path, message: 'must be a list of non-empty strings' }];
  }
  const entries = value.map(trimmedText);
  const names = entries.filter((entry): entry is string => entry !== undefined);
  if (names.length !== entries.length) {
    return [{ path, message: 'must be a list of non-empty strings' }];
  }
  if (new Set(names).size !== names.length) {
    return [{ path, message: 'lists a value twice' }];
  }
  return [];
}

export function uefEmailProblem(value: RawJson, path: string): UefRuleProblem | undefined {
  if (typeof value === 'string' && UEF_EMAIL_PATTERN.test(value)) return undefined;
  return { path, message: 'must be an email address' };
}

export function uefDateProblem(value: RawJson, path: string): UefRuleProblem | undefined {
  if (typeof value === 'string' && UEF_CIVIL_DAY.safeParse(value).success) return undefined;
  return { path, message: 'must be a YYYY-MM-DD calendar date' };
}

const UEF_ISO_CURRENCY_CODES: ReadonlySet<string> = new Set(Intl.supportedValuesOf('currency'));

export function uefCurrencyProblem(value: RawJson, path: string): UefRuleProblem | undefined {
  if (
    typeof value === 'string' &&
    UEF_CURRENCY_PATTERN.test(value) &&
    UEF_ISO_CURRENCY_CODES.has(value)
  ) {
    return undefined;
  }
  return { path, message: 'must be an ISO 4217 currency code such as USD' };
}

const UEF_FOUR_PLACES_PATTERN = /^\d+(\.\d{1,4})?$/;

const UEF_PERCENT_PATHS: readonly string[] = [
  '.percent_of_guarantee',
  '.split_percent',
  'invoices[].lines[].tax_rate',
];

const UEF_SIGNED_AMOUNT_PATHS: ReadonlySet<string> = new Set([
  'events[].settlement.balance',
  'events[].settlement.adjustment',
]);

export function uefDecimalProblem(
  fieldPath: string,
  value: number,
  path: string
): UefRuleProblem | undefined {
  if (fieldPath.endsWith('.latitude')) {
    return value < -90 || value > 90
      ? { path, message: 'must be a latitude between -90 and 90' }
      : undefined;
  }
  if (fieldPath.endsWith('.longitude')) {
    return value < -180 || value > 180
      ? { path, message: 'must be a longitude between -180 and 180' }
      : undefined;
  }
  if (UEF_PERCENT_PATHS.some((suffix) => fieldPath.endsWith(suffix))) {
    return value >= 0 && value <= 100 && UEF_FOUR_PLACES_PATTERN.test(String(value))
      ? undefined
      : { path, message: 'must be a percent from 0 to 100 with at most four decimal places' };
  }
  if (fieldPath.endsWith('invoices[].lines[].quantity')) {
    return value >= 0 && UEF_FOUR_PLACES_PATTERN.test(String(value))
      ? undefined
      : { path, message: 'must be a zero or positive quantity with at most four decimal places' };
  }
  if (UEF_SIGNED_AMOUNT_PATHS.has(fieldPath)) {
    return UEF_MONEY_PATTERN.test(String(Math.abs(value)))
      ? undefined
      : { path, message: 'must be an amount with at most two decimal places' };
  }
  if (fieldPath.endsWith('ledger_items[].amount')) {
    return value > 0 && value < UEF_MAX_AMOUNT && UEF_MONEY_PATTERN.test(String(value))
      ? undefined
      : {
          path,
          message: 'must be a positive amount under 10,000,000,000 with at most two decimal places',
        };
  }
  return value < 0 || !UEF_MONEY_PATTERN.test(String(value))
    ? {
        path,
        message: 'must be a zero or positive amount with at most two decimal places',
      }
    : undefined;
}

// Match the importer's seat identity before deduplication can discard a linked bill.
export function uefCrewContactKeys(person: JsonObject): string[] {
  const email = typeof person.email === 'string' ? person.email.trim().toLowerCase() : '';
  const phone = typeof person.phone_number === 'string' ? person.phone_number.trim() : '';
  return [...(email ? [`email:${email}`] : []), ...(phone ? [`phone:${phone}`] : [])];
}

export function uefBookingPayableProblems(event: JsonObject, path: string): UefRuleProblem[] {
  const problems: UefRuleProblem[] = [];
  const text = (value: RawJson) =>
    typeof value === 'string' ? value.trim() || undefined : undefined;
  const rows = (value: RawJson) => (Array.isArray(value) ? value.filter(isJsonObject) : []);
  const lines = new Map<string, JsonObject | null>();
  rows(event.ledger_items).forEach((line, index) => {
    if (text(line.notes)?.startsWith('source=crew_offer;')) {
      problems.push({
        path: `${path}.ledger_items[${index}].notes`,
        message: 'Crew payout markers are reserved.',
      });
    }
    const ref = text(line.external_id);
    if (ref) lines.set(ref, lines.has(ref) ? null : line);
  });
  const linked = new Set<string>();
  const unlinked = new Set<string>();
  const shifts = rows(event.shifts);
  const ids = new Map<string, number>();
  for (const shift of shifts) {
    const id = text(shift.external_id);
    if (id) ids.set(id, (ids.get(id) ?? 0) + 1);
  }
  shifts.forEach((shift, i) => {
    const people = rows(shift.crew);
    const id = text(shift.external_id);
    const currency = text(shift.currency)?.toUpperCase();
    const contacts = new Map<string, number>();
    for (const person of people) {
      for (const key of uefCrewContactKeys(person)) {
        contacts.set(key, (contacts.get(key) ?? 0) + 1);
      }
    }
    people.forEach((person, j) => {
      const field = `${path}.shifts[${i}].crew[${j}].payables`;
      const parts = rows(person.payables);
      if (
        person.payables !== undefined &&
        (!parts.length ||
          text(person.status)?.toUpperCase() !== 'BOOKED' ||
          !id ||
          ids.get(id) !== 1 ||
          !text(person.email) ||
          uefCrewContactKeys(person).some((key) => contacts.get(key) !== 1) ||
          !currency)
      ) {
        problems.push({
          path: field,
          message:
            'Linked pay requires a BOOKED crew email, unique email and phone on the shift, a distinct shift external_id and currency.',
        });
      }
      const seen = new Set<string>();
      parts.forEach((part, k) => {
        const at = `${field}[${k}]`;
        const ref = text(part.ledger_ref);
        const line = ref ? lines.get(ref) : undefined;
        const component = text(part.component);
        const sequence = part.sequence;
        // A paid allowance and a later top-up share a component, but never a ledger reference.
        const key = component === 'SUPPLEMENT' ? `SUPPLEMENT:${String(sequence)}` : component;
        if (
          !key ||
          !component ||
          !['FEE', 'SUPPLEMENT', 'PER_DIEM'].includes(component) ||
          (component !== 'PER_DIEM' && seen.has(key)) ||
          (component === 'SUPPLEMENT'
            ? typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 1
            : sequence !== undefined)
        ) {
          problems.push({
            path: at,
            message:
              'Use at most one FEE. Give each SUPPLEMENT a distinct positive sequence. Omit sequence for FEE and PER_DIEM.',
          });
        } else {
          seen.add(key);
        }
        if (
          !ref ||
          !/^soundcheck:ledger_item:\S+$/.test(ref) ||
          !line ||
          text(line.type)?.toUpperCase() !== 'PAYABLE' ||
          linked.has(ref)
        ) {
          problems.push({
            path: at,
            message: 'Reference one unclaimed Soundcheck PAYABLE on this event.',
          });
        } else if (
          text(line.notes) ||
          !text(line.currency) ||
          (component !== 'PER_DIEM' && text(line.currency)?.toUpperCase() !== currency)
        ) {
          problems.push({
            path: at,
            message:
              'State the bill currency and omit custom notes. Fees and supplements must use the shift currency.',
          });
        } else {
          linked.add(ref);
        }
      });
      if (!seen.has('FEE')) {
        unlinked.add(`Crew offer payout - ${text(shift.title) ?? ''}`);
      }
    });
  });
  for (const line of rows(event.ledger_items)) {
    const ref = text(line.external_id);
    if (
      ref?.startsWith('soundcheck:ledger_item:') &&
      !linked.has(ref) &&
      text(line.type)?.toUpperCase() === 'PAYABLE' &&
      unlinked.has(text(line.description) ?? '')
    ) {
      problems.push({
        path: `${path}.ledger_items`,
        message:
          'Crew payouts could duplicate booked pay. Export the workspace again with booking payable references or review these payouts before importing.',
      });
      break;
    }
  }
  return problems;
}

export function uefDuplicateRefProblems(
  refs: (string | undefined)[],
  collection: string,
  prefix: string
): UefRuleProblem[] {
  const seen = new Set<string>();
  const problems: UefRuleProblem[] = [];
  refs.forEach((ref, index) => {
    if (ref === undefined) return;
    if (seen.has(ref)) {
      problems.push({
        path: `${prefix}${collection}[${index}].ref`,
        message: `repeats ref ${ref}`,
      });
      return;
    }
    seen.add(ref);
  });
  return problems;
}

export function uefDuplicateExternalIdProblems(
  externalIds: (string | undefined)[],
  collection: string,
  prefix: string
): UefRuleProblem[] {
  const firstByExternalId = new Map<string, number>();
  const problems: UefRuleProblem[] = [];
  externalIds.forEach((externalId, index) => {
    if (externalId === undefined) return;
    const first = firstByExternalId.get(externalId);
    if (first === undefined) {
      firstByExternalId.set(externalId, index);
      return;
    }
    problems.push({
      path: `${prefix}${collection}[${index}].external_id`,
      message: `repeats ${collection}[${first}]; one external_id names one record`,
    });
  });
  return problems;
}

export function uefDuplicateActNameProblems(
  names: (string | undefined)[],
  prefix: string
): UefRuleProblem[] {
  const firstByName = new Map<string, number>();
  const problems: UefRuleProblem[] = [];
  names.forEach((name, index) => {
    if (name === undefined) return;
    const key = name.toLowerCase();
    const first = firstByName.get(key);
    if (first === undefined) {
      firstByName.set(key, index);
      return;
    }
    problems.push({
      path: `${prefix}acts[${index}].name`,
      message: `repeats acts[${first}] by name, ignoring case`,
    });
  });
  return problems;
}
