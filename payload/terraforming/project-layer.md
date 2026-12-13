# Package context and optional project additions

Read when resolving consumer context or performing an explicitly requested customization.

## Default resolution

Use the one selected Plant composition from the explicit consumer root. Resolve
`resolveConduct({consumer})` before conversation or bounded work. For a selected
task use `resolveContext({consumer, capabilityId, roleId, flowId})`, supplying only
applicable identities; for acting-role behavior use
`resolveRole({consumer, roleId, capabilityId, flowId})`. These methods return an object whose `resources` array contains ordered
descriptors with `owner`, `path`, `absolute` and `layer`; read that array. Resolution does not dispatch roles or grant authority.

Layers identify `baseline`, `task`, `process`, `role`, `delegation` and `project`
resources. A selected capability automatically resolves its declared actor when
that actor exists in role metadata. Otherwise no role is invented; caller-supplied
role placeholders retain their declared identity until explicitly bound.

Package contracts load directly from their authoritative owners. Existing applicable
consumer additions load last. Missing optional additions, mirrored files, inventories,
role configs or native wrappers are normal; they do not block package behavior.
Never combine several independently selected Plants to guess a context. Unknown or
conflicting identities remain explicit gaps before dependent work.

Automatic addition lookup covers existing consumer `AGENTS.md`,
`.cadence/shared-conduct.md` and the mirrored paths of selected resources. Other
confirmed additions are explicit caller inputs, not an automatic config scan:

```js
plant.resolveContext({
  consumer,
  capabilityId: 'delivery-dev-story-ship',
  flowId: 'confirmed-delivery-flow',
  projectAdditions: [
    {path: 'docs/project-delivery.md', roleId: 'senior-dev', flowId: 'confirmed-delivery-flow'}
  ]
});
```

Addition paths are consumer-relative. Optional scope fields must match the
selected capability, role or flow before that file is included. `capabilityId`
selects the task contract; `flowId` only scopes additions and does not discover
or execute a flow by itself. Missing addition files are normal, while unsafe or
linked paths fail closed. Keep confirmed binding persistence in the consumer.

`effectiveCapabilities({consumer})` applies actual owner/actor and status metadata
from an existing mirrored task `SKILL.md` (frontmatter or its metadata table).
Here project `owner` names the acting role; the installed resource owner remains
unchanged. `resolveContext` uses that same effective actor, and optional adapters
resolve it again at invocation rather than embedding a stale role. Planned tasks
are not rendered as native adapters. Conflicting metadata, unsupported role IDs
or an explicit role inconsistent with a project task override fail closed;
unknown custom roles never fall back to the original actor.

Resolve links relative to their containing resource and retain its owner. Consumer
configuration paths resolve under the consumer root, never under the dependency.
Project-wide additions apply across roles; applicable role, flow and role-within-flow
additions narrow them. Explicit user direction applies within scope; platform limits
remain authoritative. Resolve contradictory instructions before dependent effects.

## On-demand customization

First entry reads package contracts and existing project facts without creating
mirrored trees, empty defaults, configuration templates, work plans or retro journals.
Persist only actual requested customizations, durable work or confirmed bindings at
an agreed consumer-owned destination. Templates are optional authoring inputs,
not required startup output. Installed resources remain immutable.

Existing authored mirrored additions remain supported. They describe the same role
or task, not a second implementation or a prerequisite to reading the package.
Preserve their full bytes, metadata, additions and confirmed choices. Optional
`.cadence/project-layer.json` provenance can support reconciliation; its absence is
not a setup gap for direct package context.

## Native adapters

Native discovery wrappers and host profiles are explicit opt-in for a selected
host integration. They may reference package contracts and optional additions
without requiring a mirrored behavioral tree. Use `renderHostAdapters({consumer, runtimes, capabilityIds, check})` for requested
Codex/Claude discovery adapters; omit `capabilityIds` only when all active public
capabilities are wanted. `check: true` previews without writes. Preserve existing
authored adapters and the consumer bootstrap. Internal helpers remain
private and planned capabilities inactive. Package-direct role execution can use
an available authorized dispatch mechanism without native wrapper files.

For product-owned frontdoors outside Plant capability metadata, explicitly supply
`entries: [{id, owner, path, sha256}]` to the same renderer. Paths are relative to
the named installed package in this consumer; the complete entry bytes must match
the supplied SHA256. This selection owns only the requested native adapter name,
not the Plant capability implementation. Use `capabilityIds: []` when only product
frontdoors are requested. Unknown owners, unsafe paths, duplicate product IDs and
integrity mismatches fail before writes. Product adapters load installed conduct,
then their owning product entry and applicable project additions.

Actual model/effort settings must reach that mechanism before being reported as
applied. Reading Markdown or generating a profile does not retier a running session
or prove host discovery, delegation or access.

## Ownership and repeatability

Existing consumer files are entirely project-owned. Do not refresh bodies,
frontmatter, timestamps or generated-looking blocks merely because Plant changed.
The sole automatic link repair is an exact, unique, proven link to the same source
whose installed location moved. Missing, edited, duplicate or conflicting provenance
stays untouched and is reported for requested repair.

Where a legacy inventory exists, `sourceHash` describes the source used at creation;
`observedSourceHash` describes the currently installed source. Differing hashes are
observations, not permission to overwrite or bless authored content. No automatic
deletion of retired wrappers. Explicit native migration is separate work.

Read-only checks and unchanged resolution write no files or timestamps. Requested
writes stay within the consumer root and reject symlinked output paths. Follow the
consumer storage policy; never persist credentials in inventories or links.

## Explicit retirement preview

Use `planRetirement({consumer, candidates, legacyGenerators, historicalPackages,
normalizeGeneratedBlocks, cleanupEmptyDirectories})` only for requested legacy retirement. Optional `legacyGenerators` selects installed owner providers
with `{owner, version, module, exportName}`. The safe package-relative `.cjs`
module's named synchronous export reconstructs
`{outputs: [{path, bytes, kind}]}`; `kind` is optional and defaults to `skill-entry`.
No consumer callbacks or arbitrary hash declarations establish ownership. Omitted
candidates select recorded inventory outputs and selected provider outputs.

Supported owner-declared output kinds and path limits are:

| Kind | Eligible path shape |
|---|---|
| `skill-entry` | Safe identity `SKILL.md` under `skills/`, `.agents/skills/` or `.claude/skills/` |
| `configuration-scaffold` | `.cadence/` JSON/YAML/TOML or supported `.claude`/`.codex` settings/config files |
| `resolution-route`, `conduct-route` | `.cadence/` Markdown |
| `plan-template`, `journal-template` | `.cadence/` or `docs/` Markdown/JSON/YAML; supported root work-plan/retro Markdown names |
| `bookkeeping` | `.cadence/project-layer.json` or `.cadence/bootstrap.json` |

Preview reads without writes. Apply through `applyRetirement({consumer, plan})`
checks selected package/module preimages, re-evaluates providers, then compares
the complete selection, inventory and all file preimages before unlinking anything.
Exact complete bytes from a known producer are required; a block hash alone is
insufficient. Explicit provider proof can retire unchanged empty generated config,
resolution/conduct routes, work-plan and journal scaffolds. Modified settings,
actual conduct additions, work and journal records remain intact. Inventory-only
legacy reconstruction retains its conservative protected-path rules.

Root authority files (`AGENTS.md`, `CLAUDE.md`, root `README.md`), actual history,
knowledge, bindings, records, credentials and
secrets remain protected even when a provider declares a supported kind. Unknown,
stale, conflicting, linked, escaping and non-regular provenance is preserved or
blocks dependent apply. Directory cleanup is off by default and never recursive.

Bookkeeping retires last. Bootstrap bookkeeping requires exact complete producer
bytes; project-layer inventory requires verified canonical original-renderer proof
even when a selected provider supplies identical ledger bytes. Provider raw JSON
cannot substitute for that proof. The default preview schedules an existing
project-layer ledger even when it is not its own recorded output and no provider
returns it. This never creates an absent ledger. Canonical proof requires the exact
known header, original ordered package composition, complete expected record set,
every record source/generator/observed hash and exact canonical serialized bytes.
Unknown records, custom metadata, missing entries, changed known fields or new
header shapes keep the ledger. Original/current package data is admitted before
loading through the passive data loader; inventory-selected code is never executed.

Project-layer
inventory additionally requires every recorded output selected and eligible,
checked missing or proven normalized. Retained authored outside bytes may remain
only after their generated block is proven normalized and no routing still depends
on the ledger. Unknown/custom inventory metadata, unreviewed outputs, unresolved
routing, blocked paths or other preserved recorded files keep the inventory. Actual
provider-only configs/plans outside the inventory remain untouched but do not retain
that ledger solely by their presence. Otherwise it
may retire last with its exact producer proof;
never rewrite it to hide unresolved ownership.

An exact generated `.cadence/run-history.json` recording scaffold additionally
requires exact `{schema_version: 1, enabled: boolean, path: string}` schema and
a safe consumer-owned `.cadence/` or `docs/run-history/` JSONL/NDJSON/log path
that excludes credentials,
secrets, authentication, knowledge and bindings before any history read. The
referenced history must be absent or an
exclusively owned empty regular file. Actual nonempty history preserves its config;
history identity/content/existence is rechecked before any unlink. History records
are never deleted by this configuration retirement.


### Original artifact proof

When the installed source changed, optional `historicalPackages` descriptors use
`{owner, version, directory, archive, integrity}`. Directory and original archive
are explicit absolute paths inside the consumer; `integrity` is known sha512 SRI.
Validate owner/version, archive integrity, exact archive metadata, manifest file
inventory and every payload byte/hash against the extracted directory. Record and
recheck archive, metadata, payload and ancestor preimages before mutations. Use the
current passive loader, never execute the historical package index. Historical
owner/version/hash must match recorded generation provenance; do not guess an old
source or rewrite base links to the artifact cache.

### Optional block normalization

`normalizeGeneratedBlocks: true` explicitly permits removal of one uniquely marked,
recorded generated block when its complete bytes match the trusted reconstructed
source. Default is false. Preserve every byte outside that span, including authored
frontmatter and additions. A block hash, unknown template or edited block does not
justify normalization. Preview records spans/hashes/preimages rather than authored
text; apply rechecks all evidence before guarded existing-file writes and deletion.
No empty wrapper or template is generated as a replacement.

For `.cadence/shared-conduct.md`, a selected installed provider may prove its
complete old generated prefix with `kind: conduct-route`. Under the same explicit
normalization opt-in, remove only that exact prefix and preserve every suffix byte;
edited or unknown prefixes are not inferred. For interleaved additions, derive
known complete H2 sections only from that same provider's complete original bytes:
require an exact leading generation/additions-header anchor and newline-only empty
source slot. Remove only unique ordered exact section matches, including the known
generated leading header, through one ordered non-overlapping multi-span
normalization per file. Preserve every interleaved authored byte and tail. Edited,
missing, duplicate or out-of-order sections remain and appear in preview
`normalizationGaps`; no caller-defined spans or guessed whitespace are admitted.

Root `AGENTS.md`, `CLAUDE.md` and
`README.md` are never deleted. Only a unique exact Plant-generated marker block
with complete recorded source/generator proof may normalize inside them; Gardener
markers and all authored rules remain untouched. Observation-only project ownership
is not normalization proof.

Surviving authored links or unresolved legacy routing retain the required project
resolution route and inventory; report `unresolvedProjectRouting`. Explicit subset
selection conservatively retains both routes when recorded outputs remain unreviewed,
without reading those unselected files. Normalization
must never strip an authored route to make cleanup appear complete. Exact generated
core/user-direction and catalogued role README wrappers may retire under the same
full proof, while their actual authored additions remain project-owned. Pure skill
contract wrappers under `references/records.md` or `history/SKILL.md` may retire
only with exact entire known-generation bytes; mixed or actual records stay
protected. This exception never waives knowledge, bindings or credential protection.

`accountedAuthority` is a read-only ledger exception for root authority files with
exact metadata `{kind: reference, base: <same root file>, ownership: project,
observedSourceHash: <sha256>}`. It additionally requires one admitted historical
root resource matching the recorded package/version/hash and shared canonical
original-renderer proof for the ledger, with no Plant markers or surviving legacy routing.
The root file remains byte-for-byte intact and preimage-checked; accounting permits
ledger retirement only, never root deletion or normalization. Unknown/custom
metadata, absent artifact/ledger proof or routing retains the inventory. No fabricated
provider or caller-supplied raw JSON is needed for canonical inventory accounting.

Re-plan after changes or completed apply. This is conservative cleanup,
not a filesystem transaction against concurrent writers.

### Optional empty-directory cleanup

`cleanupEmptyDirectories: true` previews only ancestors of finally eligible retired
scaffold files. It never selects the consumer root, unrelated empty directories,
dependencies, caches or Git. `directories` contains ancestors proven empty after
admitted file/child removals, deepest first; `directoryPreservations` records related
nonempty or unproven directories. Capture identity, mode, timestamps and exact
sorted entry membership before file mutations.

Directory evidence drift preserves that directory and its parents without granting
new removal authority; otherwise valid file retirement may continue. After admitted
file actions, recheck each directory's identity/mode and actual emptiness, then use
nonrecursive removal only. New data, links/reparse paths, changed identity and races
preserve the directory. Return `removedDirectories` and `preservedDirectories`;
never sweep unrelated leftovers or recreate empty scaffolds. Default resolution,
bootstrap and retirement without this explicit opt-in perform no directory cleanup.
