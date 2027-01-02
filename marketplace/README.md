# UEF integration marketplace

[Open the marketplace](https://soundchecklive.github.io/live-event-tools/) or [get the JSON catalog](https://soundchecklive.github.io/live-event-tools/uef-marketplace.json). To compare a calendar with a ticketing tool, look at the ticketing tool's **outputs** and the calendar's **inputs**. Both use the same field names from [UEF 2.0](https://docs.soundchecklive.io/features/imports/universal-event-format).

**Listing a tool is free.** Anyone can submit a mapping or keep one up to date. You do not need a partnership, a logo or a paid Soundcheck plan. A provider may charge for its own API, and individual products can have plan or permission requirements.

The catalog needs no login or API key. The starter listings describe selected fields from public documentation. Their names and logos identify the tools. A listing grants no account access.

## Open the catalog

Try [Luma → Google Calendar](https://soundchecklive.github.io/live-event-tools/#compare?collection=events&from=luma&to=google_calendar) in your browser. To build an offline copy, use Node.js 20 or later and run these commands from the repository root.

```bash
npm ci
npm run build
npm run marketplace:build
```

- Open `dist/uef-marketplace.html`. **Browse tools** filters by direction, collection, field and listing status. **Compare fields** shows the intersection and gaps for a sender and a receiver. **UEF fields** links each tool to its exact input or output. It includes fields that no listing covers.
- Read `dist/uef-marketplace.json` for the same data in a program. It includes the UEF version, collection labels, field definitions, listings and tested sample documents. The `program` object records the free listing policy. Each entry has its listing digest, optional brand and maintainer, and any reviewed native scopes. Downloading a single listing gives you only the editable mapping.
- Run `npm run marketplace:check` to print the directory and verify every listing. Run `npm run -s marketplace:preview -- luma` for a UEF document built from invented examples.

For example, [Luma](listings/luma.json) sends a title as `name`. [Google Calendar](listings/google_calendar.json) accepts a title as `summary`. They share `events[].title`. A location string can also match, but it cannot supply Soundcheck's separate `venue_ref` on its own. A gap can mean an incomplete listing. Check the linked sources before deciding that a provider lacks a feature.

**API reference** and **File format** describe selected fields. **Sample tested** means the output matched its fixtures and passed the UEF checker. It says nothing about the opposite direction. A shared field still needs compatible values, time zones, permissions, identifiers and error handling. Check Soundcheck's [integrations guide](https://docs.soundchecklive.io/integrations) for available product connections.

## Publishing

After the checks on `main` pass, the [CI workflow](https://github.com/soundchecklive/live-event-tools/blob/main/.github/workflows/ci.yml) publishes the tested HTML as `index.html` and the catalog as `uef-marketplace.json` on GitHub Pages. Pull requests stage the same two files for testing. Only the deployment job on a push to `main` can publish them. For a correction or withdrawal, update the source on `main` through a reviewed pull request and check the live page and JSON after deployment.

## Choose a path

| Who | What to do | What gets reviewed |
| --- | --- | --- |
| Someone proposing a tool or reporting a gap | [Open a marketplace issue](https://github.com/soundchecklive/live-event-tools/issues/new?template=connector.yml) with public references. | The use case, possible duplicates, and which tool sends or accepts each field. |
| A community contributor or provider adding or correcting a mapping | [Submit from the builder](#build-a-listing-in-your-browser) or send a pull request with one listing and synthetic cases where applicable. | Field semantics, privacy, reproducibility and compatibility with the existing listing. |
| A volunteer maintaining a mapping | [Volunteer, arrange a handoff or step down](https://github.com/soundchecklive/live-event-tools/issues/new?template=maintainer.yml) using your own GitHub account. | Consent, scope, supporting references and any open corrections. |
| A provider seeking a verified native integration | In the viewer, choose **Listing & partner options** for an existing tool or **List a tool for free** for a new one. Select a direction, then draft an email or download a brief for [the partner team](mailto:info@soundchecklive.io?subject=Native%20integration%20and%20UEF%20listing). | Provider identity, support arrangements, API terms, permissions, field coverage and change handling. See the [partner guide](https://docs.soundchecklive.io/developers/partners). |

These paths share one tool ID. Providers can build on community work. A listing, OAuth app or passing test never grants partner status, adds a credential or switches on a connection.

## Maintain a listing

**Open to maintainers** means anyone can volunteer. **Community maintained** gives credit to a volunteer who agreed to track changes in the provider's docs, check proposed corrections and keep synthetic examples current. Anyone can still contribute. For a handoff, the incoming volunteer confirms in the issue. Stepping down leaves the mapping available for the next volunteer.

**Verified native** applies only to the reviewed tool, exact listing revision, direction and UEF collection. For example, reviewing a calendar's event output would say nothing about its event input. A community maintainer and a native partner can work on the same tool. Requesting a listing or providing a logo never adds a badge.

### Logos and brand changes

Use the [listing form](https://github.com/soundchecklive/live-event-tools/issues/new?template=connector.yml) to share the correct product name, a public provider asset link, usage guidance or a removal request. If needed, use the [private trademark contact](../TRADEMARKS.md). The viewer shows initials until artwork is reviewed. It never requests a logo from a provider when opened.

### Publisher review

Soundcheck reviews each change before publication. Submit only mapping data in listing PRs. The CI check for fork submissions keeps the [curation records](curation.json) and [brand files](brands) separate. Review the source and evidence before accepting a change to either file in the publisher repository.

- **Community** — After the volunteer opts in, record the tool `id`, public `github` handle without the at sign and numeric `issue` in `maintainers`. Replace the record for a handoff or remove it on withdrawal. Credit confers no repository permissions.
- **Brand** — Check the official source, permitted usage and product identity. Save the original square PNG at `brands/<id>.png` (32–512 px, at most 64 KiB). Record the exact `id`, `name`, `homepage`, public HTTPS `source` and lowercase file `sha256` in [the index](brands/index.json). Remove the asset and record together to return to initials. A brand review is separate from a native review.
- **Native** — Copy only the public record approved by the partner team into `native`. Check the tool `id`, `side`, `collection`, exact listing file `sha256`, public Soundcheck `support` guide and exclusive UTC `validUntil` date. Never put partner evidence or account details in this repository. A change to the listing invalidates the badge until reviewed again, so corrections can proceed without preserving an outdated claim.
- **Withdrawal** — Remove the affected approval and rebuild the catalog. A static copy cannot learn about a later withdrawal. Consumers must refresh from the publisher, check the digest and treat the approval as expired at 00:00 UTC on `validUntil`. A catalog is never an authorization source.

Run `npm run test:marketplace` after changes. Check both directions in the viewer. The starter listings are independent references, with no partner designations.

## Contribute a listing

### Build a listing in your browser

1. Open [Build a listing](https://soundchecklive.github.io/live-event-tools/#build) for a new product. For a correction, find the tool and choose **Edit mapping**. The editor keeps its ID, product name and website. Use the [listing form](https://github.com/soundchecklive/live-event-tools/issues/new?template=connector.yml) for a brand change.
2. Choose **Sends to UEF** or **Accepts from UEF**, select a collection and link the provider's public reference. Enter the provider field and start typing the UEF name. For example, map `address.street` to `address` in Venues. Use **Add field** for another pair or **Add mapping** for another collection or direction.
3. For a timed event output, try **Add timed event fields**. Check the suggested provider paths against the actual API. Open **Test event mapping** and choose **Create example cases** to try the mapping with invented records. Edit these JSON cases to describe real differences in the format. Use [Luma's listing](https://soundchecklive.github.io/live-event-tools/#build?tool=luma) to see a fallback path and expected refusals.
4. Check **Review draft**. Follow **Go to field** to correct the first problem. The editor uses the same checks as the CLI and shows changes to existing mappings. **Download listing** saves the proposal. **Download UEF sample** saves just the accepted example events for a tested output.
5. Choose **Submit for review** in the online builder. For an edit, check **Changes to this listing**. Open **Listing JSON** to inspect the exact file. Choose **Community contributor** or **I represent this provider**. Add a short note if it would help the reviewer.
6. Confirm that you can share the proposal and that it contains no credentials, private URLs or personal data. Choose **Send to Soundcheck**. Keep the reference that appears after receipt. You don't need a GitHub account.

The builder keeps edits in this tab until you send or download them. Sending passes the listing, your chosen role, optional note, confirmation, request reference and, for edits, the original revision to Soundcheck. Reviewers check the proposal privately. They may open a public pull request for the listing. Your note stays with the review. A submission cannot verify a provider, publish a listing or connect an account.

If receipt is uncertain, retry without changing anything. This reuses the same reference. If someone has updated the listing, download your work and compare it with the latest version before reapplying the change. For offline work, use **Download listing** before closing the tab and **Open JSON** to resume in the [online builder](https://soundchecklive.github.io/live-event-tools/#build).

To use GitHub instead, put the downloaded file in [marketplace/listings](listings) with its original filename. Run the checks below and open a pull request with only that file. You can also [suggest a change in an issue](https://github.com/soundchecklive/live-event-tools/issues/new?template=connector.yml) and link the public documentation.

### Edit the JSON directly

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

To test changes to the viewer, run `npm run test:marketplace:browser` after the build. The tests open the generated file in an offline browser context. Install Chrome or set `CHROME_BIN` to a local Chromium executable.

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
