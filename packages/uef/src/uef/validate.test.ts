import { describe, expect, it } from 'vitest';

import type { JsonObject } from '../shared/parseBoundaryTypes.js';
import { getUefExamples } from './examples.js';
import { getUefSchemaPackage } from './package.js';
import { MAX_VALIDATE_UEF_BYTES, UEF_DOCS_URL, UEF_SCHEMA_VERSION } from './version.js';
import { validateUef } from './validate.js';

function gig(patch: JsonObject = {}): JsonObject {
  return {
    schema_version: '2.0',
    projects: [
      { ref: 'p1', name: 'Spring Tour' },
      { ref: 'p2', name: 'Festivals' },
    ],
    venues: [{ ref: 'v1', name: 'Paradiso' }],
    clients: [{ ref: 'c1', name: 'Acme' }],
    acts: [{ ref: 'a1', name: 'The Velvet Hours' }],
    events: [
      {
        title: 'Paradiso',
        event_date: '2027-04-02',
        end_date: '2027-04-03',
        project_ref: 'p1',
        venue_ref: 'v1',
        days: [
          {
            date: '2027-04-02',
            phases: ['SHOW'],
            run_of_show: [{ name: 'Set', start: '21:00', act_ref: 'a1' }],
          },
        ],
        ...patch,
      },
    ],
  };
}

const errorAt = (path: string, message: string) =>
  expect.objectContaining({ path, message: expect.stringContaining(message), severity: 'error' });

describe('validateUef', () => {
  it('links one booking to one payable in its own event without comparing its rate to the bill', () => {
    const ref = 'soundcheck:ledger_item:original';
    const person = {
      email: 'crew@example.test',
      status: 'BOOKED',
      payables: [{ ledger_ref: ref, component: 'FEE' }],
      rate: 800,
    };
    const shift = {
      title: 'Audio',
      external_id: 'shift-1',
      currency: 'USD',
      seats: 1,
      crew: [person],
    };
    const line = {
      external_id: ref,
      type: 'PAYABLE',
      description: 'Crew offer payout - Audio',
      amount: 1200,
      currency: 'USD',
      recorded_status: 'PAID',
    };
    const file = (crew: JsonObject[], items: JsonObject[]) =>
      gig({ shifts: [{ ...shift, crew }], ledger_items: items });
    expect(validateUef(file([person], [line])).errors).toEqual([]);
    for (const items of [
      [],
      [line, line],
      [{ ...line, type: 'RECEIVABLE' }],
      [{ ...line, currency: 'CAD' }],
      [{ ...line, currency: undefined }],
      [{ ...line, notes: 'source=crew_offer;offer_id=foreign' }],
    ]) {
      expect(validateUef(file([person], items)).valid).toBe(false);
    }
    for (const crew of [
      [person, { ...person, email: 'someone@example.test' }],
      [{ ...person, status: 'PENDING' }],
      [{ ...person, email: undefined }],
      [{ ...person, payables: [{ ledger_ref: 'other', component: 'FEE' }] }],
      [{ ...person, payables: [{ ledger_ref: ref, component: 'SUPPLEMENT' }] }],
      [{ ...person, payables: [{ ledger_ref: ref, component: 'FEE', sequence: 2 }] }],
      [{ ...person, payables: [{ ledger_ref: ref, component: 'TRAVEL' }] }],
      [{ ...person, payables: [] }],
      [{ email: person.email, rate: 300 }],
      [{ email: person.email, status: person.status, rate: person.rate }],
    ]) {
      expect(validateUef(file(crew, [line])).valid).toBe(false);
    }
    const other = {
      ...line,
      description: 'Rental',
      external_id: 'soundcheck:ledger_item:separate',
    };
    expect(validateUef(file([person], [line, other])).valid).toBe(true);
    const supplemental = {
      ...person,
      payables: [
        ...person.payables,
        { ledger_ref: other.external_id, component: 'SUPPLEMENT', sequence: 1 },
      ],
    };
    expect(validateUef(file([supplemental], [line, other])).errors).toEqual([]);
  });

  it('preserves distinct allowance bills, even in another currency, and live supplements after a fee is voided', () => {
    const bill = (id: string, amount: number, currency: string) => ({
      external_id: `soundcheck:ledger_item:${id}`,
      type: 'PAYABLE',
      description: id,
      amount,
      currency,
    });
    const first = bill('allowance', 80, 'EUR');
    const extra = bill('top-up', 40, 'EUR');
    const remaining = bill('supplement', 100, 'USD');
    const allowance = { ledger_ref: first.external_id, component: 'PER_DIEM' };
    const topUp = { ledger_ref: extra.external_id, component: 'PER_DIEM' };
    const supplement = { ledger_ref: remaining.external_id, component: 'SUPPLEMENT', sequence: 2 };
    const check = (payables: JsonObject[], items: JsonObject[]) =>
      validateUef(
        gig({
          shifts: [
            {
              title: 'Audio',
              external_id: 's1',
              currency: 'USD',
              seats: 1,
              crew: [{ email: 'crew@example.test', status: 'BOOKED', payables }],
            },
          ],
          ledger_items: items,
        })
      );
    expect(check([allowance, topUp], [extra, first]).errors).toEqual([]);
    expect(check([supplement], [remaining]).errors).toEqual([]);
    expect(check([allowance, allowance], [first]).valid).toBe(false);
    expect(check([{ ...allowance, sequence: 1 }], [first]).valid).toBe(false);
    expect(check([allowance], [{ ...first, currency: undefined }]).valid).toBe(false);
    expect(check([supplement], [{ ...remaining, currency: 'EUR' }]).valid).toBe(false);
    expect(
      check(
        [supplement, { ...supplement, ledger_ref: first.external_id }],
        [remaining, { ...first, currency: 'USD' }]
      ).valid
    ).toBe(false);
  });

  it('rejects linked crew that would collapse by phone or email in either order', () => {
    const ref = 'soundcheck:ledger_item:fee';
    const line = {
      external_id: ref,
      type: 'PAYABLE',
      amount: 200,
      currency: 'USD',
      description: 'Crew',
    };
    const linked = {
      status: 'BOOKED',
      email: 'crew@example.test',
      phone_number: '+12025550123',
      payables: [{ ledger_ref: ref, component: 'FEE' }],
    };
    const other = {
      status: 'BOOKED',
      email: 'different@example.test',
      phone_number: '+12025550124',
    };
    const check = (crew: JsonObject[]) =>
      validateUef(
        gig({
          shifts: [{ title: 'Audio', external_id: 's1', currency: 'USD', seats: 2, crew }],
          ledger_items: [line],
        })
      );
    expect(check([linked, other]).errors).toEqual([]);
    for (const conflict of [
      { ...other, phone_number: ' +12025550123 ' },
      { ...other, email: 'CREW@example.test' },
    ]) {
      for (const crew of [
        [conflict, linked],
        [linked, conflict],
      ]) {
        expect(check(crew).errors.some((issue) => issue.path.endsWith('.payables'))).toBe(true);
      }
    }
  });

  it.each(['Confirmed', 'on-hold', 'Canceled'])(
    'accepts the booking word %s as a gig status',
    (status) => {
      expect(validateUef(gig({ status }))).toMatchObject({ valid: true, errors: [] });
    }
  );

  it.each(getUefExamples().map((example, index) => [index, example] as const))(
    'accepts example %i',
    (_index, example) => {
      expect(validateUef(example)).toEqual({
        valid: true,
        errors: [],
        missing_required: [],
        schema_version: UEF_SCHEMA_VERSION,
      });
    }
  );

  it('accepts the values import accepts: any letter case for statuses, zones, timestamps, local clocks and civil calls', () => {
    const result = validateUef({
      ...gig({
        end_date: undefined,
        days: [],
        status: ' draft ',
        timezone: 'America/Chicago',
        currency: 'EUR',
        start_time: '2027-04-02T18:00:00-05:00',
        end_time: '2027-04-02 23:00',
        shifts: [
          { fee_type: 'hourly', call_start: '2027-04-02', call_end: '2027-04-02T23:00:00Z' },
        ],
        ledger_items: [
          { type: 'income', description: 'Deposit', amount: 2500.5, status: 'paid' },
          { type: 'EXPENSE', description: 'Backline', amount: 120, provenance: { page: 2 } },
        ],
        provenance: { source_system: 'contract.pdf' },
        ref: 'e1',
      }),
      leads: [{ name: 'Sam', email: 's@x.test', event_date: '2027-06-01', event_ref: 'e1' }],
      projects: [
        {
          ref: 'p1',
          name: 'Tour',
          status: 'confirmed',
          start_date: '2027-04-01',
          end_date: '2027-04-01',
        },
        { ref: 'p2', name: 'F' },
      ],
    });
    expect(result.errors).toEqual([]);
  });

  it('accepts a full gig with project, venue, days and acts, as an object or a JSON string', () => {
    expect(validateUef(gig()).valid).toBe(true);
    expect(validateUef(JSON.stringify(gig())).valid).toBe(true);
  });

  it.each(['2.0', '2.3'])('accepts schema_version %s', (schema_version) => {
    expect(
      validateUef({ schema_version, events: [{ title: 'Show', event_date: '2027-04-02' }] }).valid
    ).toBe(true);
  });

  it('accepts a padded schema_version', () => {
    expect(
      validateUef({
        schema_version: ' 2.0',
        events: [{ title: 'Show', event_date: '2027-04-02' }],
      }).valid
    ).toBe(true);
  });

  it('accepts a zero fee or rate, which states no pay instead of inheriting the position default', () => {
    expect(
      validateUef(
        gig({
          default_performance_fee: 0,
          shifts: [{ title: 'Load In', position: 'Tech', seats: 1, fee: 0 }],
        })
      ).valid
    ).toBe(true);
  });

  it('refuses a document that carries no records', () => {
    const result = validateUef({ schema_version: '2.0' });
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([
      errorAt(
        '$',
        'The UEF document has no records to import; add members, clients, venues, projects, events or another collection'
      ),
    ]);
  });

  it.each(['1.0', '3.0'])('refuses schema_version %s', (schema_version) => {
    const result = validateUef({ schema_version, target_type: 'EVENT' });
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([errorAt('schema_version', 'UEF 1.0 is no longer imported')]);
  });

  it.each([
    [{ position: 'Stage Hand', required: false }, true],
    [{ position: 'AV Lead', section: 'Technical – Audio & Backline', required: true }, true],
    [{ position: 'Stage Hand', required: 'no' }, false],
    [{ position: 'Stage Hand', section: 4 }, false],
  ])('checks team template slot %j: valid %s', (slot, valid) => {
    const result = validateUef({
      schema_version: '2.0',
      staffing_plans: [{ name: 'House crew', positions: [slot] }],
    });
    expect(result.valid).toBe(valid);
  });

  const timing = {
    start_clock: '17:00',
    duration_minutes: 360,
    sections: [{ title: 'Load In', start_offset_minutes: -180, duration_minutes: 60 }],
  };

  it.each([
    ['a dated TEMPLATE gig', { status: 'TEMPLATE', event_date: '2027-04-02' }, true],
    ['an undated TEMPLATE gig with timing', { status: 'TEMPLATE', template_timing: timing }, true],
    [
      'a break section',
      {
        status: 'TEMPLATE',
        template_timing: { ...timing, sections: [{ ...timing.sections[0], item_type: 'break' }] },
      },
      true,
    ],
    ['an undated gig with no timing', { status: 'TEMPLATE' }, false],
    ['an undated ACTIVE gig with timing', { status: 'ACTIVE', template_timing: timing }, false],
    [
      'a start that is not a clock',
      { status: 'TEMPLATE', template_timing: { ...timing, start_clock: '5pm' } },
      false,
    ],
    [
      'an unknown section kind',
      {
        status: 'TEMPLATE',
        template_timing: { ...timing, sections: [{ ...timing.sections[0], item_type: 'meal' }] },
      },
      false,
    ],
    [
      'a shift section on a TEMPLATE gig',
      {
        status: 'TEMPLATE',
        event_date: '2027-04-02',
        provenance: { catalog_key: 'soundcheck.gig.wedding' },
        shifts: [{ position: 'AV Lead', section: 'Technical – Audio & Backline' }],
      },
      true,
    ],
  ])('checks %s: valid %s', (_name, patch, valid) => {
    const result = validateUef({
      schema_version: '2.0',
      events: [{ title: 'Wedding Reception', ...patch }],
    });
    expect(result.valid).toBe(valid);
  });

  it('requires schema_version and reports it as missing', () => {
    const result = validateUef({ events: [] });
    expect(result.valid).toBe(false);
    expect(result.missing_required).toEqual(['schema_version']);
  });

  it.each([
    ['a 1.0 key', { ...gig(), target_type: 'EVENT' }, 'target_type', 'not a UEF 2.0 field'],
    ['a nested unknown key', gig({ members: [] }), 'events[0].members', 'not a UEF 2.0 field'],
    ['an impossible date', gig({ event_date: '2027-02-30' }), 'events[0].event_date', 'pattern'],
    [
      'an unknown phase',
      gig({ days: [{ date: '2027-04-02', phases: ['ENCORE'] }] }),
      'events[0].days[0].phases[0]',
      'allowed values',
    ],
    [
      'a fractional seat count',
      gig({ shifts: [{ seats: 1.5 }] }),
      'events[0].shifts[0].seats',
      'integer',
    ],
  ])('rejects %s', (_name, document, path, message) => {
    const result = validateUef(document);
    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual(errorAt(path, message));
  });

  it('lists a missing title with its row path in missing_required', () => {
    const result = validateUef(gig({ title: undefined }));
    expect(result.missing_required).toContain('events[0].title');
  });

  it.each([
    ['a ref to nothing', gig({ venue_ref: 'nope' }), 'events[0].venue_ref', 'not a ref in venues'],
    [
      'an act ref to nothing',
      gig({ days: [{ date: '2027-04-02', run_of_show: [{ name: 'Set', act_ref: 'x' }] }] }),
      'events[0].days[0].run_of_show[0].act_ref',
      'not a ref in acts',
    ],
    [
      'an affiliation to nothing',
      gig({ affiliated_project_refs: ['x'] }),
      'events[0].affiliated_project_refs',
      'not a ref in projects',
    ],
    [
      'a duplicated affiliation',
      gig({ affiliated_project_refs: ['p2', 'p2'] }),
      'events[0].affiliated_project_refs',
      'lists a value twice',
    ],
    [
      'an affiliation to its own project',
      gig({ affiliated_project_refs: ['p1'] }),
      'events[0].affiliated_project_refs',
      "gig's own project_ref",
    ],
    [
      'a venue ref and an inline venue',
      gig({ venue: { name: 'Other' } }),
      'events[0].venue',
      'not both',
    ],
    [
      'a client ref and an inline client',
      gig({ client_ref: 'c1', client: { name: 'Other' } }),
      'events[0].client',
      'not both',
    ],
    [
      'a non-UUID project_id',
      gig({ project_ref: undefined, project_id: 'not-a-uuid' }),
      'events[0].project_id',
      'must be a UUID',
    ],
    [
      'both project_ref and project_id',
      gig({ project_id: '11111111-1111-4111-8111-111111111111' }),
      'events[0].project_id',
      'not both',
    ],
    [
      'an end before the start',
      gig({ end_date: '2027-04-01', days: [] }),
      'events[0].end_date',
      'before event_date',
    ],
    [
      'times on a multi-day gig',
      gig({ start_time: '2027-04-02T18:00:00Z' }),
      'events[0].start_time',
      'dates only',
    ],
    [
      'a day outside the gig',
      gig({ days: [{ date: '2027-04-09' }] }),
      'events[0].days[0].date',
      "outside the gig's dates",
    ],
    [
      'a repeated day',
      gig({ days: [{ date: '2027-04-02' }, { date: '2027-04-02' }] }),
      'events[0].days[1].date',
      'repeats another day',
    ],
    [
      'a duplicated day phase',
      gig({ days: [{ date: '2027-04-02', phases: ['SHOW', 'SHOW'] }] }),
      'events[0].days[0].phases',
      'lists a value twice',
    ],
    [
      'a cue that is not HH:MM',
      gig({ days: [{ date: '2027-04-02', run_of_show: [{ name: 'Set', start: '9pm' }] }] }),
      'events[0].days[0].run_of_show[0].start',
      'HH:MM',
    ],
    [
      'an unknown project status',
      {
        ...gig(),
        projects: [
          { ref: 'p1', name: 'Tour', status: 'ACTIVE' },
          { ref: 'p2', name: 'F' },
        ],
      },
      'projects[0].status',
      'ACTIVE is not one of PLANNING',
    ],
    [
      'a project that ends before it starts',
      {
        ...gig(),
        projects: [
          { ref: 'p1', name: 'Tour', start_date: '2027-05-01', end_date: '2027-04-01' },
          { ref: 'p2', name: 'F' },
        ],
      },
      'projects[0].end_date',
      'before start_date',
    ],
    ['an unknown gig status', gig({ status: 'published' }), 'events[0].status', 'not one of'],
    ['an unknown zone', gig({ timezone: 'Mars/Base' }), 'events[0].timezone', 'IANA timezone'],
    ['a padded zone', gig({ timezone: ' America/Chicago' }), 'events[0].timezone', 'IANA timezone'],
    ['an offset zone', gig({ timezone: '+05:30' }), 'events[0].timezone', 'IANA timezone'],
    ['a lowercase currency', gig({ currency: 'eur' }), 'events[0].currency', 'currency code'],
    ['a padded currency', gig({ currency: ' USD' }), 'events[0].currency', 'currency code'],
    [
      'a padded event date',
      gig({ event_date: ' 2027-04-02 ' }),
      'events[0].event_date',
      'YYYY-MM-DD',
    ],
    ['a blank venue ref', gig({ venue_ref: '' }), 'events[0].venue_ref', 'must not be blank'],
    [
      'an unreadable start',
      gig({ end_date: undefined, start_time: 'tonight' }),
      'events[0].start_time',
      'timestamp',
    ],
    [
      'an unknown fee type',
      gig({ shifts: [{ fee_type: 'weekly' }] }),
      'events[0].shifts[0].fee_type',
      'not one of FIXED, HOURLY',
    ],
    [
      'an unreadable call',
      gig({ shifts: [{ call_end: 'later' }] }),
      'events[0].shifts[0].call_end',
      'civil date',
    ],
    [
      'an unreadable day call',
      gig({ shifts: [{ days: [{ date: '2027-04-02', call_start: 'early' }] }] }),
      'events[0].shifts[0].days[0].call_start',
      'civil date',
    ],
    [
      'a shift day that is not a date',
      gig({ shifts: [{ days: [{ date: 'Friday' }] }] }),
      'events[0].shifts[0].days[0].date',
      'must match pattern',
    ],
    [
      'a lowercase shift currency',
      gig({ shifts: [{ currency: 'eur' }] }),
      'events[0].shifts[0].currency',
      'currency code',
    ],
    [
      'a pack item with a blank name and no external_id',
      gig({ pack_items: [{ name: '' }] }),
      'events[0].pack_items[0]',
      'needs a non-blank name or external_id',
    ],
    [
      'an unknown ledger type',
      gig({ ledger_items: [{ type: 'tip', description: 'Tip jar', amount: 5 }] }),
      'events[0].ledger_items[0].type',
      'not one of INCOME',
    ],
    [
      'an unknown ledger status',
      gig({ ledger_items: [{ type: 'INCOME', description: 'Fee', amount: 5, status: 'void' }] }),
      'events[0].ledger_items[0].status',
      'not one of UNPAID, PAID',
    ],
    [
      'a ledger currency spelled out',
      gig({
        ledger_items: [{ type: 'INCOME', description: 'Fee', amount: 5, currency: 'Dollars' }],
      }),
      'events[0].ledger_items[0].currency',
      'currency code',
    ],
    [
      'a negative ledger amount',
      gig({ ledger_items: [{ type: 'INCOME', description: 'Fee', amount: -5 }] }),
      'events[0].ledger_items[0].amount',
      'positive amount',
    ],
    [
      'a zero ledger amount',
      gig({ ledger_items: [{ type: 'INCOME', description: 'Fee', amount: 0 }] }),
      'events[0].ledger_items[0].amount',
      'positive amount',
    ],
    [
      'a ledger amount too large for the ledger',
      gig({ ledger_items: [{ type: 'INCOME', description: 'Fee', amount: 1e10 }] }),
      'events[0].ledger_items[0].amount',
      'under 10,000,000,000',
    ],
    [
      'a receivable marked paid on import',
      gig({
        ledger_items: [{ type: 'RECEIVABLE', description: 'Balance', amount: 5, status: 'paid' }],
      }),
      'events[0].ledger_items[0].status',
      'recording its payment',
    ],
    [
      'a ledger amount past two decimals',
      gig({ ledger_items: [{ type: 'INCOME', description: 'Fee', amount: 1.005 }] }),
      'events[0].ledger_items[0].amount',
      'two decimal places',
    ],
    [
      'a ledger currency written as a word',
      gig({
        ledger_items: [{ type: 'INCOME', description: 'Fee', amount: 5, currency: 'Dollars' }],
      }),
      'events[0].ledger_items[0].currency',
      'ISO 4217 currency code',
    ],
    [
      'a ledger currency written as a symbol',
      gig({ ledger_items: [{ type: 'INCOME', description: 'Fee', amount: 5, currency: '$' }] }),
      'events[0].ledger_items[0].currency',
      'ISO 4217 currency code',
    ],
    [
      'a negative default performance fee',
      gig({ default_performance_fee: -50 }),
      'events[0].default_performance_fee',
      'positive amount',
    ],
    [
      'a default performance fee past two decimals',
      gig({ default_performance_fee: 1.005 }),
      'events[0].default_performance_fee',
      'two decimal places',
    ],
    [
      'a latitude outside the globe',
      gig({ latitude: 500 }),
      'events[0].latitude',
      'latitude between -90 and 90',
    ],
    [
      'a lead naming a gig that is not in the document',
      {
        ...gig(),
        leads: [{ name: 'Sam', email: 's@x.test', event_date: '2027-06-01', event_ref: 'nope' }],
      },
      'leads[0].event_ref',
      'not a ref in events',
    ],
    [
      'an unknown lead status',
      {
        ...gig(),
        leads: [{ name: 'Sam', email: 's@x.test', event_date: '2027-06-01', status: 'BOGUS' }],
      },
      'leads[0].status',
      'BOGUS is not one of PENDING, COMPLETED',
    ],
    [
      'a malformed member email',
      { ...gig(), members: [{ email: 'not-an-email' }] },
      'members[0].email',
      'email address',
    ],
    [
      'an act name duplicated by case alone',
      {
        ...gig(),
        acts: [{ ref: 'a1', name: 'The Velvet Hours' }, { name: 'the velvet hours' }],
      },
      'acts[1].name',
      'ignoring case',
    ],
    [
      'a repeated inventory external_id',
      {
        ...gig(),
        inventory: [
          { name: 'Mic A', external_id: 'X1' },
          { name: 'Mic B', external_id: 'X1' },
        ],
      },
      'inventory[1].external_id',
      'one external_id names one record',
    ],
  ])('rejects %s', (_name, document, path, message) => {
    const result = validateUef(document);
    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual(errorAt(path, message));
  });

  it('rejects a repeated ref and a repeated external_id', () => {
    const result = validateUef({
      schema_version: '2.0',
      venues: [
        { ref: 'v', external_id: 'X', name: 'A' },
        { ref: 'v', external_id: 'X', name: 'B' },
      ],
    });
    expect(result.errors).toEqual([
      errorAt('venues[1].ref', 'repeats ref v'),
      errorAt('venues[1].external_id', 'one external_id names one record'),
    ]);
  });

  it('lets records without an external_id sit side by side', () => {
    expect(
      validateUef({
        schema_version: '2.0',
        events: [
          { title: 'One', event_date: '2027-05-01' },
          { title: 'Two', event_date: '2027-05-02' },
        ],
      }).valid
    ).toBe(true);
  });

  it.each([
    ['invalid JSON text', '{', 'Invalid JSON string'],
    ['a non-object', [], 'must be a JSON object'],
    ['JSON text that is not an object', '[1]', 'must be a JSON object'],
    ['an oversized string', `"${'x'.repeat(MAX_VALIDATE_UEF_BYTES)}"`, 'exceeds'],
    [
      'an oversized object',
      { schema_version: '2.0', notes: 'x'.repeat(MAX_VALIDATE_UEF_BYTES) },
      'exceeds',
    ],
  ])('rejects %s at $', (_name, input, message) => {
    expect(validateUef(input).errors).toEqual([errorAt('$', message)]);
  });

  it('rejects an object that cannot be serialized', () => {
    const cyclic: JsonObject = { schema_version: '2.0' };
    cyclic.self = cyclic;
    expect(validateUef(cyclic).errors).toEqual([errorAt('$', 'cannot be serialized')]);
  });
});

describe('validateUef: integers fit the Postgres int4 column they are stored in', () => {
  const song = (tempo: number): JsonObject => ({
    schema_version: '2.0',
    songs: [{ title: 'Opener', tempo }],
  });

  it.each([
    ['a guest count of 2147483647', gig({ guest_count: 2147483647 })],
    ['a song tempo of 1', song(1)],
    ['a song tempo of 999', song(999)],
  ])('accepts %s', (_name, document) => {
    expect(validateUef(document)).toMatchObject({ valid: true, errors: [] });
  });

  it.each([
    [
      'a guest count',
      gig({ guest_count: 2147483648 }),
      'events[0].guest_count',
      'must be <= 2147483647',
    ],
    ['a song tempo of 1000', song(1000), 'songs[0].tempo', 'must be <= 999'],
    ['a song tempo of 0', song(0), 'songs[0].tempo', 'must be >= 1'],
    ['a negative song tempo', song(-1), 'songs[0].tempo', 'must be >= 1'],
    ['a fractional song tempo', song(120.5), 'songs[0].tempo', 'must be integer'],
  ])('rejects %s', (_name, document, path, message) => {
    expect(validateUef(document).errors).toEqual([{ path, message, severity: 'error' }]);
  });

  it.each([
    ['a negative guest count', gig({ guest_count: -1 }), 'events[0].guest_count', 'must be >= 0'],
    [
      'a negative venue capacity',
      { schema_version: '2.0', venues: [{ name: 'Paradiso', capacity: -1 }] },
      'venues[0].capacity',
      'must be >= 0',
    ],
    [
      'a position rating above 5',
      {
        schema_version: '2.0',
        members: [{ email: 'ann@example.com', positions: [{ name: 'A1', rating: 6 }] }],
      },
      'members[0].positions[0].rating',
      'must be <= 5',
    ],
    [
      'a cue more than 365 days after its day',
      {
        schema_version: '2.0',
        events: [
          {
            title: 'Gala',
            event_date: '2027-04-02',
            days: [
              {
                date: '2027-04-02',
                run_of_show: [{ name: 'Late set', start: '01:00', days_later: 366 }],
              },
            ],
          },
        ],
      },
      'events[0].days[0].run_of_show[0].days_later',
      'must be <= 365',
    ],
  ])('rejects %s, which the API would refuse', (_name, document, path, message) => {
    expect(validateUef(document).errors).toEqual([{ path, message, severity: 'error' }]);
  });
});

describe('validateUef: member roles', () => {
  const withRole = (role: string): JsonObject => ({
    ...gig(),
    members: [{ email: 'ann@example.com', role }],
  });

  it.each([
    ['a misspelt role is corrected with a warning', 'Adnim', 'warning', "'Adnim' is read as Admin"],
    [
      'an Owner is imported as Admin with a warning',
      'Owner',
      'warning',
      'an Owner is imported as Admin',
    ],
    [
      'text that matches no role is refused',
      'Manager',
      'error',
      "unknown role 'Manager'; use Member, Admin, Finance or Gig Coordinator",
    ],
  ])('%s', (_name, role, severity, message) => {
    const result = validateUef(withRole(role));
    expect(result.errors).toEqual([{ path: 'members[0].role', message, severity }]);
    expect(result.valid).toBe(severity === 'warning');
  });

  it('reads a blank role as Member and reports nothing', () => {
    expect(validateUef(withRole(''))).toEqual({
      valid: true,
      errors: [],
      missing_required: [],
      schema_version: UEF_SCHEMA_VERSION,
    });
  });
});

describe('getUefSchemaPackage', () => {
  it('returns the 2.0 schema, the examples and the docs link', () => {
    const pack = getUefSchemaPackage();
    expect(pack.schema_version).toBe('2.0');
    expect(pack.examples).toHaveLength(2);
    expect(pack.docs_url).toBe(UEF_DOCS_URL);
    expect(pack.schema.required).toEqual(['schema_version']);
    expect(pack.schema.additionalProperties).toBe(false);
  });
});
