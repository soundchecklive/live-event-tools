# Soundcheck Live Event Tools

Open-source schemas, CLIs, and reference catalogs for the live-event industry — maintained by [Soundcheck Live](https://soundchecklive.io) and licensed under [Apache-2.0](LICENSE).

## Packages

| Package | Description |
| --- | --- |
| [`@soundchecklive/uef`](packages/uef) | **Universal Event Format (UEF 2.0)** — JSON Schema, standalone validator, examples, and conformance suite covering 9 live-event business archetypes. |
| [`@soundchecklive/cli`](packages/cli) | **Soundcheck Live CLI** (`soundchecklive` / `soundcheck`) — setup helper for coding agents and keyless browser for the public live-event directory. |
| [`@soundchecklive/places`](packages/places) | **Public Places Catalog** — curated seed dataset of well-known US live-event venues and hotels with typed TypeScript search and lookup helpers. |

## Quick Start

### Validate a UEF 2.0 document (`@soundchecklive/uef`)

```ts
import { validateUef, getUefExamples } from '@soundchecklive/uef';

const [example] = getUefExamples();
const result = validateUef(example);
console.log(result.valid, result.errors);
```

### Search venues & hotels (`@soundchecklive/places`)

```ts
import { searchPlaces, getPlaceById } from '@soundchecklive/places';

const nashvilleVenues = searchPlaces('Nashville', { type: 'venue' });
const msg = getPlaceById('venue_madison-square-garden');
```

### Wire up an AI agent or browse the public directory (`@soundchecklive/cli`)

```bash
npx @soundchecklive/cli init --client claude-code --dry-run
npx @soundchecklive/cli directory cities
npx @soundchecklive/cli directory venues --city austin--tx--us
```

## Development

Requires Node `>=20.0.0` (`.nvmrc` pins `24.23.0` for local development) and npm.

```bash
npm install
npm run build
npm run typecheck
npm test
```

## Community & Policies

- [Contributing Guide](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security Policy](SECURITY.md)
- [Trademarks](TRADEMARKS.md)
- [Apache-2.0 License](LICENSE)
