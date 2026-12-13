# Contributing to Assistant Base

Thank you for helping. This repository is part of [Cadence](https://github.com/cadence-garden)
and is licensed under Apache-2.0. Contributions are accepted under the same licence.

## Layout

- `payload/` holds the assistant content: roles (`agents/`), skills, docs and
  scripts. It is the source; edit it directly.
- `package-manifest.json` holds the catalog (roles, capabilities, contextual modules)
  and the sha256 of every payload file. The catalog is edited by hand. The file list is
  generated.
- `lib/` is the role loader (plain CommonJS, no dependencies). `toolshed/` is a second
  owner with its own manifest and payload, exported as `@cadence-garden/assistant-base/toolshed`.

## Build and test

```
npm run build   # regenerate the generated parts (manifest file hashes)
npm test        # distribution, packaging and package tests
npm pack        # the exact tarball that is published
```

CI runs `npm test` on every pull request. Once the Cadence repositories are public it
also packs all four packages from source, installs them into a fresh project with no
registry token and runs `scripts/compose-check.cjs` (see `.github/workflows/ci.yml`).

## Conventions

- English only. No machine-specific paths, credentials or tokens in any file.
- Shipped files carry no references to external trackers; name Skills, roles and
  presets by their ids instead. A test enforces this.
- Role pins (`extends.revision`) must stay current: when a parent role changes, its
  children are re-pinned in the same release.
- Releases are published from CI with npm trusted publishing and provenance.
