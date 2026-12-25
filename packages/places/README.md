# @soundchecklive/places

Curated **public industry reference catalog** for live-event venues and hotels in select US metros, with zero-dependency TypeScript lookup and search helpers.

This is **not** a CRM database, **not** a complete world directory, and **not** a booking or availability system.

## Coverage

Seeded US metros include New York City, Los Angeles, Denver / Morrison (Red Rocks), Nashville, Austin, Chicago, San Francisco, and Las Vegas. Contributions adding publicly published venue and hotel facts are welcome!

## Data Policy

- **Public facts only:** name, aliases, city/region/country, approximate lat/lng, approximate capacity or room count when commonly published, and descriptive tags.
- **No** private contact info, deal terms, org notes, or proprietary CRM fields.

## Install

```bash
npm install @soundchecklive/places
```

## Usage

```ts
import { VENUES, HOTELS, getPlaceById, searchPlaces } from '@soundchecklive/places';

const msg = getPlaceById('venue_madison-square-garden');
const arenas = searchPlaces('', { type: 'venue', tag: 'arena' });
const nycHotels = searchPlaces('midtown', { type: 'hotel', city: 'New York' });
```

You can also import the raw JSON files directly:

```ts
import venues from '@soundchecklive/places/venues.json' with { type: 'json' };
import hotels from '@soundchecklive/places/hotels.json' with { type: 'json' };
```

## Schema

| Field | Description |
| --- | --- |
| `id` | Stable kebab id, e.g. `venue_red-rocks-amphitheatre` |
| `name` | Display name |
| `aliases` | Alternate names / short names |
| `type` | `venue` or `hotel` |
| `geo` | `city`, `region`, `country`, optional `lat`/`lng` |
| `capacity` | Venues only (approximate seated/standing when known) |
| `rooms` | Hotels only (approximate room count when known) |
| `tags` | Descriptive tags, e.g. `amphitheatre`, `outdoor`, `downtown` |

## License

Apache-2.0 — see root [LICENSE](../../LICENSE).
