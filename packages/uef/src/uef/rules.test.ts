import { describe, expect, it } from 'vitest';

import { UEF_OPTION_ALIASES, UEF_OPTION_ALIASES_ON_CREATE } from './generated/ontology.js';

import {
  isUefIanaTimeZone,
  uefCurrencyProblem,
  uefDateProblem,
  uefDecimalProblem,
  uefDuplicateActNameProblems,
  uefDuplicateExternalIdProblems,
  uefDuplicateRefProblems,
  uefEmailProblem,
  uefOptionAlias,
  uefOptionProblem,
  uefStringListProblems,
  UEF_IMPORT_CHECKED_OPTION_PATHS,
} from './rules.js';

describe('isUefIanaTimeZone', () => {
  it.each(['America/New_York', 'UTC', 'Europe/Kyiv', 'US/Eastern'])('accepts %s', (zone) => {
    expect(isUefIanaTimeZone(zone)).toBe(true);
  });

  it.each([' America/New_York', 'America/New_York ', '+05:30', '-08:00', 'Local'])(
    'refuses %s',
    (zone) => {
      expect(isUefIanaTimeZone(zone)).toBe(false);
    }
  );
});

describe('uefOptionAlias', () => {
  it.each([
    ['events[].status', 'Canceled', { value: 'CANCELLED', onCreateOnly: false }],
    ['events[].status', 'complete', { value: 'COMPLETED', onCreateOnly: false }],
    ['events[].status', 'Confirmed', { value: 'ACTIVE', onCreateOnly: true }],
    ['events[].status', 'On-Hold', { value: 'DRAFT', onCreateOnly: true }],
    ['events[].status', 'on_hold', { value: 'DRAFT', onCreateOnly: true }],
    ['events[].status', '  1st   Hold ', { value: 'DRAFT', onCreateOnly: true }],
    ['events[].status', 'Played', { value: 'COMPLETED', onCreateOnly: true }],
    ['events[].status', 'ACTIVE', undefined],
    ['events[].status', 'Pending', undefined],
    ['events[].status', '-', undefined],
    ['leads[].status', 'Confirmed', undefined],
  ] as const)('reads %s %s as %j', (path, word, alias) => {
    expect(uefOptionAlias(path, word)).toEqual(alias);
  });

  it('has aliases only for events[].status, the one path api-events resolves (uefCatalog.ts)', () => {
    expect(Object.keys(UEF_OPTION_ALIASES)).toEqual(['events[].status']);
    expect(Object.keys(UEF_OPTION_ALIASES_ON_CREATE)).toEqual(['events[].status']);
  });

  it.each([
    [UEF_OPTION_ALIASES, false],
    [UEF_OPTION_ALIASES_ON_CREATE, true],
  ] as const)(
    'resolves every generated alias map entry with onCreateOnly=%s',
    (aliasMap, onCreateOnly) => {
      const entries = Object.entries(aliasMap['events[].status'] ?? {});
      expect(entries.length).toBeGreaterThan(0);
      for (const [word, value] of entries) {
        expect(uefOptionAlias('events[].status', word)).toEqual({ value, onCreateOnly });
      }
    }
  );
});

describe('uefOptionProblem', () => {
  const options = ['PENDING', 'COMPLETED'];

  it.each([
    ['PENDING', undefined],
    [' pending ', undefined],
    ['BOGUS', 'BOGUS is not one of PENDING, COMPLETED'],
  ] as const)('matches %s against the vocabulary', (value, expected) => {
    const problem = uefOptionProblem(value, options, 'leads[0].status');
    if (expected === undefined) expect(problem).toBeUndefined();
    else expect(problem).toEqual({ path: 'leads[0].status', message: expected });
  });

  it.each([
    ['Confirmed', undefined],
    ['on-hold', undefined],
    ['Pending', 'Pending is not one of ACTIVE, DRAFT'],
  ] as const)('reads %s through the aliases of its field path', (value, expected) => {
    const problem = uefOptionProblem(
      value,
      ['ACTIVE', 'DRAFT'],
      'events[0].status',
      'events[].status'
    );
    expect(problem?.message).toBe(expected);
  });

  it('skips blank and non-string values', () => {
    expect(uefOptionProblem('', options, 'p')).toBeUndefined();
    expect(uefOptionProblem('   ', options, 'p')).toBeUndefined();
    expect(uefOptionProblem(5, options, 'p')).toBeUndefined();
  });

  it('covers every import-checked option path', () => {
    expect(UEF_IMPORT_CHECKED_OPTION_PATHS.has('leads[].status')).toBe(true);
    expect(UEF_IMPORT_CHECKED_OPTION_PATHS.has('events[].shifts[].fee_type')).toBe(true);
  });
});

describe('uefStringListProblems', () => {
  it('accepts distinct non-empty lists', () => {
    expect(uefStringListProblems(['SHOW', 'TEACH'], 'phases')).toEqual([]);
  });

  it('refuses duplicates after trimming', () => {
    expect(uefStringListProblems(['SHOW', ' SHOW '], 'phases')).toEqual([
      { path: 'phases', message: 'lists a value twice' },
    ]);
  });

  it('refuses blank entries and non-arrays', () => {
    const message = 'must be a list of non-empty strings';
    expect(uefStringListProblems([' '], 'phases')).toEqual([{ path: 'phases', message }]);
    expect(uefStringListProblems('SHOW', 'phases')).toEqual([{ path: 'phases', message }]);
  });
});

describe('uefEmailProblem', () => {
  it.each(['planner@example.com', 'a@b.co'])('accepts %s', (email) => {
    expect(uefEmailProblem(email, 'members[0].email')).toBeUndefined();
  });

  it.each(['not-an-email', 'a b@c.com', 'missing-tld@', '', 5])('refuses %s', (email) => {
    expect(uefEmailProblem(email, 'members[0].email')).toEqual({
      path: 'members[0].email',
      message: 'must be an email address',
    });
  });
});

describe('uefDateProblem', () => {
  it('accepts a bare civil date', () => {
    expect(uefDateProblem('2027-04-02', 'events[0].event_date')).toBeUndefined();
  });

  it.each([' 2027-04-02 ', '2027-04-02 ', '2027-02-30', '2027-4-2', 'soon'])(
    'refuses %s',
    (value) => {
      expect(uefDateProblem(value, 'events[0].event_date')).toEqual({
        path: 'events[0].event_date',
        message: 'must be a YYYY-MM-DD calendar date',
      });
    }
  );
});

describe('uefCurrencyProblem', () => {
  it.each(['USD', 'EUR', 'JPY'])('accepts the ISO 4217 code %s', (value) => {
    expect(uefCurrencyProblem(value, 'events[0].currency')).toBeUndefined();
  });

  it.each([' USD', 'USD ', 'usd', 'Dollars', 'US', 'ABC', 'XYZ', '$'])('refuses %s', (value) => {
    expect(uefCurrencyProblem(value, 'events[0].currency')).toEqual({
      path: 'events[0].currency',
      message: 'must be an ISO 4217 currency code such as USD',
    });
  });
});

describe('uefDecimalProblem', () => {
  const ledgerMessage =
    'must be a positive amount under 10,000,000,000 with at most two decimal places';
  const decimalMessage = 'must be a zero or positive amount with at most two decimal places';

  it.each([
    ['events[0].latitude', -90, undefined],
    ['events[0].latitude', 90, undefined],
    ['events[0].latitude', 500, 'must be a latitude between -90 and 90'],
    ['venues[0].longitude', -180, undefined],
    ['venues[0].longitude', 180, undefined],
    ['venues[0].longitude', -181, 'must be a longitude between -180 and 180'],
    ['events[].ledger_items[].amount', 500, undefined],
    ['events[].ledger_items[].amount', 100.25, undefined],
    ['events[].ledger_items[].amount', 0, ledgerMessage],
    ['events[].ledger_items[].amount', -50, ledgerMessage],
    ['events[].ledger_items[].amount', 1.005, ledgerMessage],
    ['events[].ledger_items[].amount', 1e10, ledgerMessage],
    ['events[0].default_performance_fee', 0, undefined],
    ['events[0].default_performance_fee', 99.99, undefined],
    ['events[0].default_performance_fee', -1, decimalMessage],
    ['events[0].default_performance_fee', 1.005, decimalMessage],
  ] as const)('rates %s at %s', (fieldPath, value, expected) => {
    const problem = uefDecimalProblem(fieldPath, value, 'row.value');
    if (expected === undefined) expect(problem).toBeUndefined();
    else expect(problem).toEqual({ path: 'row.value', message: expected });
  });
});

describe('uefDuplicateRefProblems', () => {
  it('reports each repeat against its first occurrence', () => {
    expect(uefDuplicateRefProblems(['a', undefined, 'a', 'a'], 'venues', '')).toEqual([
      { path: 'venues[2].ref', message: 'repeats ref a' },
      { path: 'venues[3].ref', message: 'repeats ref a' },
    ]);
  });

  it('accepts distinct refs and honours the prefix', () => {
    expect(uefDuplicateRefProblems(['a', 'b'], 'venues', '$.')).toEqual([]);
    expect(uefDuplicateRefProblems(['a', 'a'], 'venues', '$.')).toEqual([
      { path: '$.venues[1].ref', message: 'repeats ref a' },
    ]);
  });
});

describe('uefDuplicateExternalIdProblems', () => {
  it('reports repeats across all collections including unkeyed ones', () => {
    expect(uefDuplicateExternalIdProblems(['X1', undefined, 'X1', ''], 'inventory', '$.')).toEqual([
      {
        path: '$.inventory[2].external_id',
        message: 'repeats inventory[0]; one external_id names one record',
      },
    ]);
  });

  it('compares trimmed keys case-sensitively', () => {
    expect(uefDuplicateExternalIdProblems(['x1', 'X1'], 'inventory', '')).toEqual([]);
  });
});

describe('uefDuplicateActNameProblems', () => {
  it('refuses names that repeat ignoring case', () => {
    expect(uefDuplicateActNameProblems(['Velvet', undefined, 'velvet'], '')).toEqual([
      {
        path: 'acts[2].name',
        message: 'repeats acts[0] by name, ignoring case',
      },
    ]);
  });

  it('accepts distinct names and honours the prefix', () => {
    expect(uefDuplicateActNameProblems(['Velvet', 'Silk'], '$')).toEqual([]);
    expect(uefDuplicateActNameProblems(['Velvet', 'velvet'], '$')).toEqual([
      {
        path: '$acts[1].name',
        message: 'repeats acts[0] by name, ignoring case',
      },
    ]);
  });
});
