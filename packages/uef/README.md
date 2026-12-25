# @soundchecklive/uef

**Universal Event Format (UEF 2.0)** — JSON Schema, standalone validator, examples, and conformance suite for live-event data interchange.

A single UEF 2.0 document carries clients, venues, stages, acts, guests, hotels, vehicles, projects, gigs (with days, run of show, shifts, crew, gear, and ledger lines), team members, inventory, songs, setlists, and leads — with cross-collection refs, civil-date rules, and closed object validation.

Full specification: [docs.soundchecklive.io/features/imports/universal-event-format](https://docs.soundchecklive.io/features/imports/universal-event-format)

## Install

```bash
npm install @soundchecklive/uef
```

## Usage

```ts
import {
  validateUef,
  getUefJsonSchema,
  getUefExamples,
  getUefSchemaPackage,
} from '@soundchecklive/uef';

const [minimal, festival] = getUefExamples();
const result = validateUef(festival);

if (!result.valid) {
  console.error(result.errors);
  console.error('Missing required:', result.missing_required);
}

// Retrieve a fresh copy of the UEF 2.0 JSON Schema
const schema = getUefJsonSchema();

// Or get version + schema + examples + docs URL together
const pkg = getUefSchemaPackage();
```

## Conformance Suite

`conformance/` ships the UEF 2.0 conformance corpus (`uef-documents.json`) plus 9 complete archetype documents covering:

- `corporate-planner`
- `dj`
- `festival-organizer`
- `house-of-worship`
- `production-company`
- `rental-house`
- `touring-artist`
- `venue`
- `wedding-band`

## License

Apache-2.0 — see root [LICENSE](../../LICENSE).
