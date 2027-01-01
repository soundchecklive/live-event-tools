# Soundcheck Live Event Tools

Open-source schemas, CLIs, and reference catalogs for the live-event industry — maintained by [Soundcheck Live](https://soundchecklive.io) and licensed under [Apache-2.0](LICENSE).

## Packages

| Package | Description |
| --- | --- |
| [`@soundchecklive/uef`](packages/uef) | **Universal Event Format (UEF 2.0)** — JSON Schema, standalone validator, examples, and conformance suite covering 9 live-event business archetypes. |
| [`@soundchecklive/cli`](packages/cli) | **Soundcheck Live CLI** (`soundchecklive` / `soundcheck`) — agent-native CLI for Soundcheck MCP tools, REST API calls, coding-agent setup, and the public live-event directory. |
| [`@soundchecklive/places`](packages/places) | **Public Places Catalog** — curated seed dataset of well-known US live-event venues and hotels with typed TypeScript search and lookup helpers. |

## Install

### UEF checker

Install [`@soundchecklive/uef` from npm](https://www.npmjs.com/package/@soundchecklive/uef). Use Node.js 20 or later and ES modules.

```bash
npm install @soundchecklive/uef@0.2.0
```

The [0.2.0 release](https://github.com/soundchecklive/live-event-tools/releases/tag/v0.2.0) includes upgrade notes, a tarball and its SHA-256 checksum. Keep `schema_version` at `"2.0"` in your UEF files.

### CLI and Places

Install the CLI and the Places catalog from [GitHub release v0.1.1](https://github.com/soundchecklive/live-event-tools/releases/tag/v0.1.1).

```bash
npm install -g https://github.com/soundchecklive/live-event-tools/releases/download/v0.1.1/soundchecklive-cli-0.1.1.tgz
npm install https://github.com/soundchecklive/live-event-tools/releases/download/v0.1.1/soundchecklive-places-0.1.0.tgz
```

## Quick Start

### Validate a UEF 2.0 document (`@soundchecklive/uef`)

```ts
import { validateUef, getUefExamples } from '@soundchecklive/uef';

const [example] = getUefExamples();
const result = validateUef(example);
console.log(result.valid, result.errors); // true []
```

### Search venues & hotels (`@soundchecklive/places`)

```ts
import { searchPlaces, getPlaceById } from '@soundchecklive/places';

const nashvilleVenues = searchPlaces('Nashville', { type: 'venue' });
const msg = getPlaceById('venue_madison-square-garden');
```

### Use the CLI from any terminal or AI agent (`@soundchecklive/cli`)

```bash
soundcheck tools list --public --raw
soundcheck call search_event_guides --public --input '{"query":"UEF"}' --raw
soundcheck login
soundcheck tools list --search events --read-only --agent json
soundcheck api GET /api/v1/events --query limit=10 --raw
soundcheck init --client claude-code --dry-run
soundcheck directory cities
soundcheck directory venues --city austin--tx--us
```

## Development

Requires Node `>=20.0.0` (`.nvmrc` pins `24.23.0` for local development) and npm.

```bash
npm install
npm run build
npm run typecheck
npm test
npm run pack:check
```

## Community & Policies

- [Contributing Guide](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security Policy](SECURITY.md)
- [Trademarks](TRADEMARKS.md)
- [Apache-2.0 License](LICENSE)
