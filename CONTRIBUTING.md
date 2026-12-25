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
