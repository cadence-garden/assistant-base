# Assistant Base

Shared runtime for [Cadence](https://github.com/cadence-garden) assistants:

- the role loader that composes installed packages, resolves roles, capabilities and
  their context;
- the **Base Assistant** every Cadence role extends, with the general assistant
  conduct (core instructions and conditional modules);
- shared tool roles (Publisher, Source Reader, Instance CRUD, Documentation
  Maintainer, Evidence Judge), exported as `@cadence-garden/assistant-base/toolshed`;
- the Cadence patterns the Base Assistant cites (from the public Cadence Patterns).

You do not normally install it yourself: Gardener and Agentic Scrum bring it in.

```js
const base = require('@cadence-garden/assistant-base');
base.verify();            // installed files match the manifest
base.roles();             // ['base-assistant']
```

Authoring tools for new assistants are not part of this package. Some links in the
shipped documents point at private Cadence repositories and return 404; they are
provenance only.

## Public interface and compatibility

These parts of Cadence are a stable public interface. They follow semantic versioning.
Until 1.0, a breaking change comes only in a new minor version (0.x → 0.y) and always
with a migration (`npx cadence-gardener migrate`); from 1.0 on, only in a new major
version.

- **Garden settings:** the `cadence` section of the garden's `package.json`, plus the
  Gardener settings file `.cadence/custom/gardener/settings.json` (operating mode and
  usage guard, from 0.1.6). Custom modes live in
  `.cadence/custom/gardener/modes/<id>.json`.
- **Operating modes:** `accountable`, and custom modes that build on it through
  `extends` (from 0.1.6).
- **Publisher formats:** the Publisher request, publication package and binding
  formats, and the files under `.cadence/publisher/`: the bindings and the
  private-terms list format.
- **Command line:** the `cadence-gardener` commands and their options.

Everything else, including the wording of assistant instructions and internal file
layout, may change in any release.

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
