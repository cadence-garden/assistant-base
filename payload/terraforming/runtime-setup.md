# Runtime selection and existing settings

Read for an explicitly requested native host integration, or when a selected
operation requires specific dispatch/model/effort settings. Native wrappers and
profiles are optional; package-direct role work uses resolved contracts and an
available authorized mechanism without first generating local files.

## Discover first, select explicitly

Reuse the user's recorded runtime choice. For requested native integration, otherwise inspect the current runtime
and available settings, then confirm which runtimes are wanted for that scope. Installation or a missing model is not a user choice.
New role examples leave `selected_runtimes` empty; populate it from that choice.
Do not enable every detected runtime or silently drop an explicitly selected one.

Use [inspect-runtime-settings.py](../scripts/inspect-runtime-settings.py) with an
explicit `--consumer` to observe only model/effort fields from standard Codex and
Claude settings. Explicit home overrides support other local configuration roots.
The helper reads no authentication files, emits no raw settings, writes nothing
and does not claim a merged effective configuration. Inspect an explicitly
configured native role/profile or current session metadata when relevant; avoid
scanning unrelated history. Other runtimes need their own verified adapter.

Known project role overrides remain authoritative. A discovered main-chat model
is not automatically the right model for a mechanical delegate. Match the role's
compute requirements and runtime support; do not translate model aliases between
providers by name. Record the source of any adopted value and preserve explicit
project choices. Do not put machine-specific discovered values into Plant examples.

## Separate the evidence states

- **Observed:** a configuration field or current launch metadata supplies a value.
- **Selected:** the user chose the runtime for this scope.
- **Generated:** its role/profile binding was rendered and validated locally.
- **Verified:** that runtime accepted the intended model/effort for the relevant
  dispatch. Settings alone do not establish this state.

Session/CLI overrides, managed policy, trusted-project loading and role profiles
may differ from file defaults. Use the runtime's effective metadata when available;
report the gap when it is not. Do not change global settings or retier a running
session merely to satisfy setup.

## Actionable missing requirements

Validate only selected runtimes. A missing required value blocks that runtime's
affected capability, not unrelated project setup. Report what was inspected,
what is absent/unavailable/conflicting, and both applicable remedies: supply a
supported binding, or explicitly narrow `selected_runtimes` if that runtime is
not needed. Never label a missing value as the user's opt-out. Legacy role configs
without selection need one explicit choice before generation; do not infer both.
Safe independent setup continues while a material choice is pending.

References for current configuration locations and layering:
[Codex configuration](https://learn.chatgpt.com/docs/config-file/config-basic),
[Claude settings](https://code.claude.com/docs/en/settings) and
[Claude model configuration](https://code.claude.com/docs/en/model-config).

## Unsupported environments

Apply [runtime compatibility](../instructions/runtime-compatibility.md). Shared
Markdown instructions can be portable; native bindings are not automatically so.
Resolve readable package contracts and optional project additions directly. Use
established tools for authorized work. An unsupported host blocks only operations
requiring an unavailable host integration; do not install guessed adapters or map
unknown model names to a supported host. Native readiness still needs verified
host loading, dispatch and effective settings.

## Optional bounded agent tests

Shared test mode may store offline requests
and reports in a consumer-chosen durable path such as `test-artifacts/<run>/`.
This is optional; no new mandatory live-ready setting or runtime is enabled.
Keep artifacts outside installed Plant/caches and follow the consumer workspace’s Git policy. The
coordinator passes the original role/skill/context plus inherited test mode,
selected project/source hashes and requested limits to each bounded child. Missing
mode/context or unavailable enforced write denial blocks live testing. The current
shared tool prepares/validates reports only; native adapter support and authenticated
model/effort telemetry remain unverified. A source entry is not runtime discovery.

The separate named Codex CLI adapter
supports bounded tool-less process probes after review of the installed binary
and its restrictions. Select explicit consumer-owned test model/effort configs and
scoped source snapshots; this does not configure or enable ordinary operational
roles. Model settings are requested, while server model identity remains unknown.
Record a real probe separately from passing adapter unit tests.
