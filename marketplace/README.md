# UEF integration marketplace

Find a tool by the data it can send or accept. To compare a calendar with a ticketing tool, look at the ticketing tool's **outputs** and the calendar's **inputs**. Both use the same field names from [UEF 2.0](https://docs.soundchecklive.io/features/imports/universal-event-format).

This repository contains an offline preview. You can explore it without a login, an API key or a running service. The starter listings are independent references to public documentation. They do not establish vendor partnerships or authorize a sync.

## Open the catalog

Use Node.js 20 or later. Run these commands from the repository root.

```bash
npm ci
npm run build
npm run marketplace:build
```

- Open `dist/uef-marketplace.html`. **Browse tools** filters by direction, collection and field. **Compare fields** shows the intersection and gaps for a sender and a receiver. **UEF fields** includes even the fields that no listing covers.
- Read `dist/uef-marketplace.json` for the same data in a program. It includes the UEF version, collection labels, field definitions, listings and tested sample documents.
- Run `npm run marketplace:check` to print the directory and verify every listing. Run `npm run -s marketplace:preview -- luma` for a UEF document built from invented examples.

For example, [Luma](listings/luma.json) sends a title as `name`. [Google Calendar](listings/google_calendar.json) accepts a title as `summary`. They share `events[].title`. A location string can also match, but it cannot supply Soundcheck's separate `venue_ref` on its own. A gap can mean an incomplete listing. Check the linked sources before deciding that a provider lacks a feature.

**API reference** and **File format** describe selected fields. **Sample tested** means the output matched its fixtures and passed the UEF checker. It says nothing about the opposite direction. A shared field still needs compatible values, time zones, permissions, identifiers and error handling. Check Soundcheck's [integrations guide](https://docs.soundchecklive.io/integrations) for available product connections.

## Choose a path

| Who | What to do | What gets reviewed |
| --- | --- | --- |
| A provider seeking a native integration | [Contact the partner team](mailto:info@soundchecklive.io?subject=Native%20integration%20and%20UEF%20listing) with your product, public docs, support owner and proposed data flow. | Provider identity, support arrangements, authorization, required permissions and how to handle changes. See the [partner guide](https://docs.soundchecklive.io/developers/partners). |
| Someone proposing a tool or reporting a gap | [Open a marketplace issue](https://github.com/soundchecklive/live-event-tools/issues/new/choose) with public references. | The use case, possible duplicates, and which tool sends or accepts each field. |
| A contributor adding or correcting a mapping | Send a pull request with one listing and synthetic cases where applicable. | Field semantics, privacy, reproducibility and compatibility with the existing listing. |

These paths share one tool ID. Providers can build on community work. A listing, OAuth app or passing test never grants partner status, adds a credential or switches on a connection.

## Contribute a listing

1. Search the catalog. For an existing tool, edit its file in [listings](listings) and keep its ID. Otherwise copy a similar listing to `marketplace/listings/<id>.json`. Use lowercase letters, digits and underscores, starting with a letter.
2. Describe one direction at a time, from the listed tool's perspective. An input receives data. An output supplies data. Leave the other array empty if it is outside the proposal. Include public HTTPS docs and note limits in `scope`.
3. Choose a UEF collection and map **UEF field → provider field** on both sides. Omit the collection prefix from each key. For example, `days[].run_of_show[].name` is relative to `events[]`. Dots separate object properties and `[]` describes an array. A mapping describes the correspondence even when conversion is necessary.
4. Check the file and run the tests. Review your diff and submit only data. Do not include real responses, contact details, secrets, private URLs, callbacks, executable expressions or trust labels.

A minimal output-only proposal for a fictional tool looks like this.

```json
{
  "format": "uef-listing/v1",
  "id": "stage_book",
  "name": "Stage Book",
  "homepage": "https://example.org/",
  "auth": "oauth2",
  "scope": "Names and street addresses for venues.",
  "inputs": [],
  "outputs": [
    {
      "collection": "venues",
      "docs": "https://example.org/docs/venues",
      "fields": { "name": "label", "address": "address.street" }
    }
  ]
}
```

`auth` identifies the illustrated surface. Use `api_key`, `oauth2` or `file_export`. A tool may support multiple methods. The listing describes one and never contains its value. Each collection appears at most once on each side. Keep files under 512 KiB.

```bash
npm run marketplace:check -- marketplace/listings/luma.json
npm run test:marketplace
```

## Test an event output

The optional `timed-events/v1` sample currently supports dated, read-only event outputs. See [Luma](listings/luma.json). Map `external_id`, `title`, `start_time`, `end_time` and `timezone`. Optionally add `location_name` or `location`. Use simple paths such as `event.start_at`. Array iteration and custom code are outside this profile.

Add 4–50 cases under `sample.cases`. Each case pairs an invented `input` record with either the full `expected` UEF event or a `refused` field name. Include a zoned single-day event, a multi-day event, an event with no zone and a refusal. Give accepted examples distinct stable IDs. Only mapped string fields or nulls belong in sample inputs.

An event output can name two paths for `location` in priority order. For example, `"location": ["geo_address_json.full_address", "geo_address_json.address"]` uses the second path only if the first is missing, null or blank. Test both cases. Other fields, including the stable ID, take exactly one path.

- Use instants with a UTC offset or `Z`. A missing zone uses the UTC date and leaves the zone unset. An invalid supplied zone fails the preview.
- The start date is local. An end before 06:00 local time counts toward the preceding operating day. Multi-day events use dates without single-day clock fields. Output starts as `Tentative`.
- A refused row or a duplicate ID stops a local batch. A refused fixture passes only when it fails at the expected field. No code in this repository sends a document to a provider.

To try another batch, save a JSON array of synthetic provider records in `rows.json` and run the following command. The silent flag keeps stdout valid JSON.

```bash
npm run -s marketplace:preview -- luma rows.json > events.uef.json
```

The workspace uses the same validator as [`@soundchecklive/uef@0.2.0`](https://www.npmjs.com/package/@soundchecklive/uef/v/0.2.0). See the [0.2.0 release](https://github.com/soundchecklive/live-event-tools/releases/tag/v0.2.0). The marketplace commands run in this checkout. Installing the checker alone gives you the validator, schema and examples.
