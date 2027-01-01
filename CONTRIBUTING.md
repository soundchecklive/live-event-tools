# Contributing

Thank you for contributing to Soundcheck Live Event Tools!

## Getting Started

1. Fork this repository and clone your fork.
2. Use Node `>=20.0.0` (or match `.nvmrc` with `nvm use`).
3. Install dependencies from the repository root:
   ```bash
   npm install
   ```
4. Create a feature branch from `main`.

## Provider listings and mappings

To add a tool or improve its inputs or outputs, follow the [marketplace guide](marketplace/README.md). Use the existing tool ID for improvements. Contribute one JSON file, public documentation and invented examples. Keep credentials, customer data, executable code and claims of approval out of listings.

If you represent the provider and want a native integration, contact the [partner team](https://docs.soundchecklive.io/developers/partners). A community contribution can proceed independently.

## Checks Before Opening a Pull Request

```bash
npm run build
npm run typecheck
npm test
```

- Keep changes focused and include tests for new behavior or catalog entries.
- For `@soundchecklive/places`, only submit **publicly published facts** (name, aliases, city/region/country, approximate capacity/room count, descriptive tags) — never private contact info, deal terms, or personal data.
- For `@soundchecklive/uef`, keep schema changes backward-compatible within `2.x` and include conformance test cases.

## Licensing of Contributions

By submitting a pull request to this repository, you agree that your contribution is licensed under the [Apache License, Version 2.0](LICENSE) (inbound = outbound), without additional terms or conditions.

## Code of Conduct

All contributors are expected to follow our [Code of Conduct](CODE_OF_CONDUCT.md).
