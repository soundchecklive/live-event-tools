import { describe, expect, it } from 'vitest';

import type { JsonObject } from '../shared/parseBoundaryTypes.js';
import { validateUef } from './validate.js';

const date = '2027-04-02';
const last = '2027-04-03';
const keyTime = { kind: 'doors', date, time: '18:00' };
const event = (patch: JsonObject, extra: JsonObject = {}): JsonObject => ({
  schema_version: '2.0',
  events: [{ title: 'Festival', event_date: date, ...patch }],
  ...extra,
});

function rejectsAt(document: JsonObject, path: string): void {
  const result = validateUef(document);
  expect(result.valid).toBe(false);
  expect(result.errors).toContainEqual(expect.objectContaining({ path, severity: 'error' }));
}

function accepts(document: JsonObject): void {
  expect(validateUef(document)).toMatchObject({ valid: true, errors: [], missing_required: [] });
}

describe('venue stage identity', () => {
  const venues = [
    {
      name: 'Hall',
      ref: 'hall',
      stages: [{ ref: 'A', name: 'Main' }, { name: 'Loft' }],
    },
    {
      name: 'Park',
      ref: 'park',
      stages: [
        { ref: 'A', name: 'Main' },
        { ref: 'B', name: 'Garden' },
      ],
    },
  ];
  const book = (...refs: string[]) =>
    event(
      {
        venue_ref: 'hall',
        stages: refs.map((stage_ref) => ({ stage_ref })),
      },
      { venues }
    );
  it('scopes references per venue and falls back to names only for unreferenced stages', () => {
    accepts(book('A', 'loFT'));
    for (const ref of ['Main', 'a', 'B']) rejectsAt(book(ref), 'events[0].stages[0].stage_ref');
    rejectsAt(book('Loft', 'LOFT'), 'events[0].stages[1].stage_ref');
  });
  it('rejects two explicit references with the same spelling within one venue', () => {
    rejectsAt(
      {
        schema_version: '2.0',
        venues: [
          {
            name: 'Room',
            stages: [
              { name: 'East', ref: 'e' },
              { name: 'West', ref: 'e' },
            ],
          },
        ],
      },
      'venues[0].stages[1].ref'
    );
  });
  it('uses the explicit reference first even if another stage has that name', () => {
    const document = event(
      { venue_ref: 'v', stages: [{ stage_ref: 'Red' }, { stage_ref: 'red' }] },
      {
        venues: [
          { name: 'Room', ref: 'v', stages: [{ name: 'Red' }, { name: 'Blue', ref: 'Red' }] },
        ],
      }
    );
    accepts(document);
  });
  it('checks stage detail limits including the normalized name and the equipment list', () => {
    const venue = (patch: JsonObject) => ({
      schema_version: '2.0',
      venues: [{ name: 'Park', stages: [{ name: 'Stage', ...patch }] }],
    });
    const equipment = Array.from({ length: 100 }, (_, i) => 'Unit ' + i);
    accepts(
      venue({
        name: 'a'.repeat(80),
        stage_size: 'x'.repeat(200),
        notes: 'x'.repeat(2000),
        house_tech: equipment,
      })
    );
    for (const patch of [
      { name: 'a'.repeat(81) },
      { stage_size: 'x'.repeat(201) },
      { notes: 'x'.repeat(2001) },
      { house_tech: [...equipment, 'Extra'] },
    ])
      rejectsAt(venue(patch), 'venues[0].stages[0]');
  });

  it('checks the length of stage booking notes', () => {
    const notes = (count: number) =>
      event(
        { venue_ref: 'hall', stages: [{ stage_ref: 'A', notes: 'a'.repeat(count) }] },
        { venues }
      );
    accepts(notes(2000));
    rejectsAt(notes(2001), 'events[0].stages[0].notes');
  });
});

describe('key times', () => {
  it('includes both dates, 11:59 after midnight, a 500 character note and noon without the flag', () => {
    accepts(
      event({
        end_date: last,
        key_times: [
          { ...keyTime, time: '00:00', past_midnight: true },
          { ...keyTime, date: last, time: '11:59', past_midnight: true, note: 'x'.repeat(500) },
          { ...keyTime, date: last, time: '12:00' },
        ],
      })
    );
  });
  it.each(['12:00', '23:59', '24:00', '7:15', '01:60'])('refuses %s after midnight', (time) => {
    rejectsAt(
      event({ key_times: [{ ...keyTime, time, past_midnight: true }] }),
      'events[0].key_times[0].time'
    );
  });
  it('enforces the key time count and the start of a multi-day span', () => {
    const entries = Array.from({ length: 200 }, () => keyTime);
    accepts(event({ key_times: entries }));
    rejectsAt(event({ key_times: [...entries, keyTime] }), 'events[0].key_times');
    rejectsAt(
      event({ end_date: last, key_times: [{ ...keyTime, date: '2027-04-01' }] }),
      'events[0].key_times[0].date'
    );
  });
  it('reports an absolute key time on an undated template without throwing', () => {
    rejectsAt(
      {
        schema_version: '2.0',
        events: [
          {
            title: 'Template',
            status: 'TEMPLATE',
            key_times: [keyTime],
            template_timing: {
              start_clock: '17:00',
              duration_minutes: 360,
              sections: [{ title: 'Load in', start_offset_minutes: -180, duration_minutes: 60 }],
            },
          },
        ],
      },
      'events[0].key_times'
    );
  });
});

describe('show timing and shift days', () => {
  const show = (cue: JsonObject, segment: JsonObject = {}) =>
    event({
      days: [
        {
          date,
          run_of_show: [{ name: 'Welcome', ...cue }],
          segments: [{ name: 'Entry', ...segment }],
        },
      ],
    });
  it('allows zero and equal durations, midnight, and catalog values', () => {
    accepts(
      show(
        {
          start: '00:00',
          end: '23:59',
          timing_mode: 'ON_CUE',
          playback_source: 'DS_IPAD',
          duration_minutes: 0,
          duration_max_minutes: 0,
          note_roles: ['SOUND'],
        },
        { start: '00:00', end: '23:59', segment_kind: 'DOORS', booking_state: 'CONTEXT_ONLY' }
      )
    );
    accepts(show({ duration_minutes: 12, duration_max_minutes: 12 }));
  });
  it.each<[string, JsonObject]>([
    ['duration_max_minutes', { duration_minutes: 1, duration_max_minutes: 0 }],
    ['timing_mode', { timing_mode: 'clock' }],
    ['playback_source', { playback_source: 'live' }],
    ['note_roles[0]', { note_roles: ['OTHER'] }],
    ['timing_label', { timing_label: 'x'.repeat(121) }],
    ['instructions', { instructions: 'x'.repeat(4001) }],
    ['speakers[0].name', { speakers: [{ name: 'x'.repeat(121) }] }],
    [
      'speakers[0].relationship',
      { speakers: [{ name: 'Announcer', relationship: 'x'.repeat(121) }] },
    ],
    ['end', { end: '24:00' }],
  ])('reports the cue field %s', (key, patch) => {
    rejectsAt(show(patch), `events[0].days[0].run_of_show[0].${key}`);
  });
  it.each<[string, string]>([
    ['end', '18:60'],
    ['segment_kind', 'unknown'],
    ['booking_state', 'unknown'],
    ['location', 'x'.repeat(201)],
    ['ensemble', 'x'.repeat(201)],
    ['gear_notes', 'x'.repeat(2001)],
  ])('reports the segment field %s', (key, value) => {
    rejectsAt(show({}, { [key]: value }), `events[0].days[0].segments[0].${key}`);
  });
  it('inspects calls on every day even for a fully staffed shift', () => {
    const shift = (end: string) =>
      event({
        end_date: last,
        shifts: [
          {
            title: 'Audio',
            seats: 1,
            fee_type: 'hourly',
            crew: [{ email: 'crew@example.test' }],
            days: [
              { date, call_start: date },
              { date: last, call_start: '2027-04-03T12:00:00Z', call_end: end },
            ],
          },
        ],
      });
    accepts(shift('2027-04-03T18:45'));
    rejectsAt(shift('evening'), 'events[0].shifts[0].days[1].call_end');
  });
});

it('reserves only the occurrence prefix at the beginning of a trimmed ledger reference', () => {
  const invoice = (external_id: string) =>
    event({
      ledger_items: [
        { type: 'RECEIVABLE', description: 'Deposit', amount: 500, currency: 'USD', external_id },
      ],
    });
  accepts(invoice('invoice:uef:occurrence:one'));
  accepts(invoice('uef:occurrences:one'));
  rejectsAt(invoice(' uef:occurrence:one '), 'events[0].ledger_items[0].external_id');
});
