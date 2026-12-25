import type { JsonObject } from '../shared/parseBoundaryTypes.js';

export function getUefExamples(): JsonObject[] {
  return [minimalUefExample(), festivalUefExample()];
}

function minimalUefExample(): JsonObject {
  return {
    schema_version: '2.0',
    source: { type: 'PASTE', name: 'minimal-example' },
    events: [{ title: 'Neighborhood Block Party', event_date: '2026-07-04' }],
  };
}

function festivalUefExample(): JsonObject {
  return {
    schema_version: '2.0',
    source: { type: 'PASTE', name: 'riverside-festival-weekend' },
    clients: [{ ref: 'riverside', name: 'Riverside Events Collective' }],
    venues: [{ ref: 'amphitheater', name: 'Riverside Amphitheater', city: 'Austin', state: 'TX' }],
    acts: [{ ref: 'headliner', name: 'The Velvet Hours', is_external: true }],
    projects: [
      {
        ref: 'summer',
        name: 'Riverside Summer Series 2026',
        client_ref: 'riverside',
        status: 'CONFIRMED',
      },
    ],
    events: [
      {
        ref: 'main-stage',
        project_ref: 'summer',
        title: 'Riverside Summer Festival — Main Stage Weekend',
        event_date: '2026-08-15',
        end_date: '2026-08-17',
        event_type: 'Festival',
        timezone: 'America/Chicago',
        notes: 'Three-day outdoor festival; main stage + side tents.',
        venue_ref: 'amphitheater',
        client_ref: 'riverside',
        days: [
          {
            date: '2026-08-15',
            phases: ['LOAD_IN', 'SHOW'],
            run_of_show: [
              { name: 'Load in', start: '08:00' },
              { name: 'Doors', start: '16:00' },
              { name: 'Headline set', start: '21:00', end: '22:30', act_ref: 'headliner' },
            ],
          },
          { date: '2026-08-16', phases: ['SHOW'] },
          { date: '2026-08-17', phases: ['SHOW', 'LOAD_OUT'], notes: 'Strike after curfew.' },
        ],
        shifts: [
          {
            title: 'FOH Engineer',
            position: 'FOH Engineer',
            seats: 1,
            call_start: '2026-08-15',
            call_end: '2026-08-17',
            notes: 'Load-in through strike',
            crew: [{ first_name: 'Dana', last_name: 'Reyes', email: 'dana@example.com' }],
          },
          {
            title: 'Monitor Engineer',
            position: 'Monitor Engineer',
            seats: 1,
            call_start: '2026-08-15',
          },
          { title: 'Stage Manager', position: 'Stage Manager', seats: 1, call_start: '2026-08-15' },
        ],
      },
    ],
  };
}
