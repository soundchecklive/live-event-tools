# @soundchecklive/uef

**Universal Event Format (UEF 2.0)** — JSON Schema, standalone validator, examples, and conformance suite for live-event data interchange.

A single UEF 2.0 document carries clients, venues, stages, acts, guests, hotels, vehicles, projects, gigs (with days, run of show, shifts, crew, gear, and ledger lines), team members, inventory, songs, setlists, and leads — with cross-collection refs, civil-date rules, and closed object validation.

See the [full UEF specification](https://docs.soundchecklive.io/features/imports/universal-event-format).

## Install

Install [`@soundchecklive/uef` from npm](https://www.npmjs.com/package/@soundchecklive/uef) in a project that uses Node.js 20 or later and ES modules.

```bash
npm install @soundchecklive/uef@0.2.0
```

The checker validates **UEF 2.0** documents. Keep `schema_version` at `"2.0"` in your files. The [0.2.0 release](https://github.com/soundchecklive/live-event-tools/releases/tag/v0.2.0) includes upgrade notes, a tarball and its SHA-256 checksum.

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

## What validation covers

`validateUef` accepts a JSON object or JSON text up to 256 KiB. It checks the schema and then applies rules that involve more than one field or record. Check `valid` and inspect each error’s `path`, `message`, and `severity`. Paths use zero-based indexes such as `events[0].days[0].segments[0].start`. A valid result can include warnings.

Validation runs locally. An importer still needs to check permissions, existing records, and other workspace-specific conditions. Preview the import before committing changes.

## Changes in 0.2.0

- A booked stage must belong to the event’s referenced venue. Give each stage a distinct name and reference within its venue. An exact reference takes priority. A stage without a reference can be selected by name, ignoring case.
- Key times fall within the event’s dates, use `HH:MM`, and have notes of at most 500 characters. Set `past_midnight` only for times before noon. Each event can have up to 200 key times.
- Cues and segments use 24-hour clocks. Use the listed timing modes and playback sources. A maximum duration must be at least the stated duration.
- Ledger identifiers starting with `uef:occurrence:` are reserved. Keep each exported crew `payables` link with its own ledger line. A linked booking needs an email. Neither that email nor the optional phone number may identify another person on the shift.
- Fees and numbered supplements use the shift currency. Keep a live supplement even if its original fee was voided. Preserve each per-diem bill and top-up separately with its own ledger reference and currency.
- A member’s optional `assessments_withheld` flag can preserve the sender’s decision to withhold assessments.
- Check every shift’s fee type and daily calls, even when all seats are filled. Use a supported event status or recognized alias. Map unknown statuses before submitting a document.

Previously accepted documents with invalid references, clocks, or options may need corrections. Later 2.x version strings can use fields understood by this checker. Unknown fields are rejected.

## Conformance Suite

The package includes 72 accepted and rejected examples in `conformance/uef-documents.json`. The `accept` flag gives the expected result and an optional `error_path` identifies a field that must fail. Nine complete documents cover the following business types.

- `corporate-planner`
- `dj`
- `festival-organizer`
- `house-of-worship`
- `production-company`
- `rental-house`
- `touring-artist`
- `venue`
- `wedding-band`

## Build from source

At the repository root, run `npm ci` and `npm pack --workspace @soundchecklive/uef`. Run `npm run pack:check` to install a fresh archive in a temporary project, typecheck an ES module consumer, and test the shipped documents.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
