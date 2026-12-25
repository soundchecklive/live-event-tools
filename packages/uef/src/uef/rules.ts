import { Temporal } from 'temporal-polyfill';
import { z } from 'zod';

import type { RawJson } from '../shared/parseBoundaryTypes.js';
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
