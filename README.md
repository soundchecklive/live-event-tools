# Soundcheck Live Event Tools

Open-source schemas, CLIs, and reference catalogs for the live-event industry — maintained by [Soundcheck Live](https://soundchecklive.io) and licensed under [Apache-2.0](LICENSE).

**[Open the UEF integration marketplace](https://soundchecklive.github.io/live-event-tools/)** to see what each tool sends and accepts, or [compare Luma with Google Calendar](https://soundchecklive.github.io/live-event-tools/#compare?collection=events&from=luma&to=google_calendar).

## Packages

| Package | Description |
| --- | --- |
| [`@soundchecklive/uef`](packages/uef) | **Universal Event Format (UEF 2.0)** — JSON Schema, standalone validator, examples, and conformance suite covering 9 live-event business archetypes. |
| [`@soundchecklive/cli`](packages/cli) | **Soundcheck Live CLI** (`soundchecklive` / `soundcheck`) — agent-native CLI for Soundcheck MCP tools, REST API calls, coding-agent setup, and the public live-event directory. |
| [`@soundchecklive/places`](packages/places) | **Public Places Catalog** — curated seed dataset of well-known US live-event venues and hotels with typed TypeScript search and lookup helpers. |

## Install (GitHub Releases — no npm account needed)

Packages are distributed as `.tgz` tarballs on [GitHub Releases](https://github.com/soundchecklive/live-event-tools/releases). Download the UEF tarball from the release you want, verify its SHA-256 checksum, and install it from the download directory. For a local build, run `npm pack --workspace @soundchecklive/uef` in this repository.

```bash
npm install -g https://github.com/soundchecklive/live-event-tools/releases/download/v0.1.1/soundchecklive-cli-0.1.1.tgz
npm install ./soundchecklive-uef-0.2.0.tgz
npm install https://github.com/soundchecklive/live-event-tools/releases/download/v0.1.1/soundchecklive-places-0.1.0.tgz
```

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

## UEF integration marketplace

Use the [marketplace](https://soundchecklive.github.io/live-event-tools/) to find a tool by field or collection. [Explore UEF fields](https://soundchecklive.github.io/live-event-tools/#fields), compare one tool's output with another's input, or [download the JSON catalog](https://soundchecklive.github.io/live-event-tools/uef-marketplace.json). The catalog works without sign-in and grants no access to a provider account.

[Build a listing](https://soundchecklive.github.io/live-event-tools/#build) in your browser or [edit a copy of Luma](https://soundchecklive.github.io/live-event-tools/#build?tool=luma). Map fields in each direction and test with invented examples. Choose **Submit for review**, identify yourself as a community contributor or provider, and check the listing before you send it. Save the reference for follow-up. Submissions are private until maintainers publish the reviewed mapping. No GitHub account is required.

You can also [build an offline copy](marketplace/README.md#open-the-catalog), download your listing and reopen it in the online builder with **Open JSON**.

**Listings are free.** Anyone can [suggest a tool or logo](https://github.com/soundchecklive/live-event-tools/issues/new?template=connector.yml), [contribute a mapping](marketplace/README.md#contribute-a-listing) or [volunteer to maintain it](https://github.com/soundchecklive/live-event-tools/issues/new?template=maintainer.yml). Providers can [request a verified native integration](https://docs.soundchecklive.io/developers/partners) through the partner program. Review applies to the specific data direction and collection. A logo identifies a tool and carries no endorsement.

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
