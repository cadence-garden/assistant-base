# Publication package contract

Reference for [publication-execute](../SKILL.md) and the draft mode of [publication-draft](../../publication-draft/SKILL.md). The caller owns content, authorization, domain rules, acceptance and workflow state; Publisher owns guarded execution, evidence upload/read-back and resumable records. Context adds no action authority. Document assignments use the separate [document contract](../../document-persist/references/document-contract.md), never this package.

## Profiles

| Profile | Skill | Compute | Authority |
| --- | --- | --- | --- |
| `publisher` | publication-execute | mechanical | Exact operations of the caller's accepted package |
| `publisher-drafting` | publication-draft | drafting | Local text from a supplied template; no external writes |

Neither profile is a queue, user command or top-level Assistant. Runtime selection needs a resolved host binding, not the presence of a Skill. A requested profile, binding, account, lease or verification capability that is absent returns a concrete gap; never silently replace publication with drafting, switch accounts or infer authority.

## Trust and immutable inputs

- The caller fills [package.template.yaml](../templates/package.template.yaml), stores it and its payloads under `artifact_root`, and passes the absolute path **and** the trusted SHA-256 in the card. The package's own `package_sha256` is never sufficient.
- Digest: SHA-256 over UTF-8 canonical JSON of all package fields except `package_sha256`: sorted keys, compact separators, Unicode preserved, no non-finite numbers. YAML mappings have unique string keys and JSON-compatible values only.
- Rehash the package, binding references and payload files before each mutation. A mismatch returns to the caller; Publisher never edits, accepts or rehashes changed inputs.
- `artifact_root`, package, payloads and outputs resolve (after symlinks) inside the root and are ignored and untracked in their repository; tracked source paths are rejected. Standalone non-repository scratch packages are unsupported. Check this with bounded read-only repository queries.
- No secrets in payloads; no command text as an operation.
- Deterministic helper: `validate-publication-package.py` from `payload/scripts/` in `@cadence-garden/assistant-base` (the tools' own package; resolve its root from `@cadence-garden/assistant-base/package.json`, because its `payload/` is not an exported module path), run as `node <assistant-base root>/bin/cadence-assistant-base.cjs python <assistant-base root>/payload/scripts/validate-publication-package.py <package_path> --expected-sha256 <trusted digest>`. It checks the digest, schema, mode and profile, vocabulary, permitted actions, bindings, paths and payload hashes; a nonzero exit blocks before any write, and Publisher records its output in `guard_observations`. An offline check establishes consistency only, not live authorization or remote freshness. `change.ready_for_review`, `item.create`, `item.update`, `item.set_status`, `item.close`, `item.reopen`, `item.link`, `board.add_item`, `taxonomy.ensure_labels`, `change.review`, `change.merge` and `release.create` are admitted by this package's validator (the sole-writer vocabulary).

## Bindings

`bindings.deployment {path, sha256}` names a frozen snapshot of the consuming plant's target binding (maintained by [publisher-target-setup](../../publisher-target-setup/SKILL.md)): provider, repository and account must match it; every declared action must be mapped there. A different target repository needs a separately hashed `target_binding {path, sha256, key}`; no per-operation repository override. Item/comment operations use a tracker-scoped target; change/branch/evidence operations use a target-scoped identity. Every write carries an `env.check_auth` guard for the exact account; a missing account never authorizes whichever account is active.

## Operations

Each ordered operation has a unique stable `id`, a permitted and bound `action`, `target`, `target_id`, exact `arguments`, verified `depends_on`, `guards`, `dedupe {key, reads}` and nonempty `verify`. Dedupe keys are stable for the logical write across packages and retries.

| Action | Permitted arguments |
| --- | --- |
| `change.create` | `title_payload`, `body_payload`, `base`, `head`, `draft` |
| `change.update` | `title_payload` and/or `body_payload` |
| `change.comment`, `comment.add` | `body_payload` |
| `change.comment_update`, `comment.update` | `comment_id`, `body_payload` |
| `evidence.upload` | `file_payload`, `source_revision` |
| `branch.push` | `branch`, existing verified `commit`; no force, no new commit, no checkout switch |
| `change.tag_add`, `change.tag_remove` | exact `label` |
| `item.tag` | exact `add` and/or `remove` lists |
| `item.assign` | exact `assignees` |
| `change.link_item` | `item_target` key of a packaged tracker item |
| `item.update` | `title_payload`, `body_payload`, `fields` (configured key → exact value) |
| `item.set_status` | `status` (configured option), required `transition_ref` |
| `change.ready_for_review` | `expected_head_sha` (exact 40-hex commit); `target_id` is the exact pull request number in the bound target repository |
| `item.create` | `type`, `title_payload`, `body_payload`; optional `labels`, `assignees`, `fields`, `parent_target` (packaged item target), entry `status` with its `transition_ref` |
| `item.close` | `reason` (`completed`, `not_planned`, `duplicate`), `transition_ref` |
| `item.reopen` | `transition_ref` |
| `item.link` | `relation` (`parent`, `sub_issue`, `blocks`, `blocked_by`, `duplicates`), `item_target` (another packaged item target) |
| `board.add_item` | `board` (bound board key) |
| `taxonomy.ensure_labels` | `labels`: `[{name, color?, description?}]` on a `repository` target |
| `change.review` | `event` (`approve`, `request_changes`, `comment`), `expected_head_sha`, `body_payload`; under the bound reviewer identity only |
| `change.merge` | `expected_head_sha`, `method` (`merge`, `squash`, `rebase`), `approval_ref` (the caller's recorded approval) |
| `release.create` | `tag` (version tag, equal to the target selector `tag`), `title_payload`, `body_payload`, `prerelease`, `target_commitish` on a `release` target |

**Targets:** kinds `item` (tracker scope), `change`, `branch`, `release` (target scope) and `repository` (either scope). Creates (`item.create`, `change.create`, `release.create`) use an unresolved identity with an exact selector (`request_id`, or `tag` for a release), an absence guard (`item.list`, `change.list`, `release.list`) and a verify read on their own new identity.

**`item.create` guards:** `item.list` absence by the dedupe selector; verify `item.get` with exact `title_sha256`, `body_sha256`, the frozen entry `status` when given and the exact `fields`. Status is never a field value. An uncertain create is reconciled by listing the publishing account's items since the lease start; never recreated.

**`item.close`/`item.reopen` guards:** `item.get` expecting the current `state`; verify the resulting `state` (`closed`/`open`).

**`item.link` guards:** `item.get` on the item; verify the exact resulting `links` (for a sub-issue, `parent:<id>` on the child).

**`change.review`/`change.merge` guards:** `change.get` expecting `{state: open, merged: false, head_sha}`; review verifies through complete `change.feedback.reviews` with the exact body; merge verifies `{merged: true, merge_head_sha}`. Merge needs the caller's recorded approval; Publisher never approves its own author identity.

**`release.create` guards:** `release.list` absence for the tag; verify `release.get` with the exact tag, `prerelease` flag and body.

**`item.update` guards:** bound item/field reads expecting the declared body hash and current values; the field must already exist with the declared type and option (never create a field or option); a value already at target is a verified no-op (`already-matching`); never clear a value unless the package names that clear; never a status. A confirmed-absent optional field returns `skipped-absent`; missing metadata, failed write and absence stay distinct.

**Live-text guard:** a write that replaces existing text (`item.update` and `change.update` with a title or body, `comment.update`, `change.comment_update`) carries a guard read on its own target expecting the current hash of each text it replaces: `body_sha256` and/or `title_sha256` on `item.get` or `change.get`, `body_sha256` on `comment.list` or `change.feedback.comments` naming the same `comment_id`; a literal hash is 64 lowercase hex. Re-read the live text immediately before the write: a different hash writes nothing and returns `blocked` `live_text_mismatch` with the expected and observed hash; live text already equal to the new text is the verified no-op `already-matching`. Never merge texts and never retry a mismatch; the caller re-reads and decides.

**`item.set_status` guards:** `transition_ref` is the caller's saved validation of role, work-item type, from → to and holds; current status (and every other workflow field the binding declares) equals `from`; exactly one mutation; read back the actual status. Never infer permission from an example status. Publisher never adds or removes a workflow label on its own; labels change only through a packaged `item.tag`.

**`change.ready_for_review` guards** (capability `pr-ready-for-review`, [development-ship](development-ship.md#pr-ready-for-review)): an `env.check_auth` guard for the bound account and a `change.get` guard on the exact pull request expecting `{state: open, merged: false, head_sha: <expected_head_sha>}`. Re-read the pull request immediately before the write. Head differs → `blocked` `head_mismatch`; closed → `blocked` `closed`; merged → `blocked` `merged`; already not a draft at the expected head → verified no-op `unchanged`; in every refusal and in `unchanged` nothing is written. Otherwise exactly one mutation, the bound ready-for-review mapping, then a `change.get` verify read expecting `{is_draft: false, head_sha: <expected_head_sha>, state: open}`. No other field changes: never reviewers, labels, assignees, title, body, base, comments or merge.

**Reads** (`guards`, `dedupe.reads`, `verify`) carry `action`, `target`, `target_id`, `arguments` and a nonempty `expect` map: exact comparisons against normalized observed fields, never predicates. Read every relevant page (including nested feedback replies); a partial read cannot match a complete snapshot. A caller's review of an earlier revision is not a guard on current state.

**Dedupe:** creates need a stable selector and absence guard; comments a body marker or content hash and authored-comment identity; uploads source hashes and attachment mappings. If an uncertain upload cannot be located and absence cannot be proved, stop `uncertain`.

## Output references and evidence

Earlier **verified** outputs may supply only `id`, `url`, `head_sha`, `body_sha256` or `content_sha256` via `{from_operation, field}`, as declared dependencies. Payload `slots` map unique literal tokens to these references; substitution is simultaneous exact text replacement, tokens never overlap, inserted values are never rescanned, order cannot change the bytes. The immutable hash covers original bytes and slot declarations; record the rendered hash separately; reads may compare `{rendered_payload_sha256: payload-key}`. An operation's own verify reads may use its tentative ID/URL only to locate the read-back.

Uploaded URLs must be credential-free HTTPS on the packaged `attachment_hosts`. Verify with `evidence.get` `mode: attachment` before the URL enters a body, and `mode: embedded` after the body update, both naming the exact returned URL. Establish both modes before writing; a provider that verifies only after embedding returns unsupported sequencing. Only the caller decides required evidence, branch-media policy and body format.

## Lease, guards and recovery

The caller holds the target serialization lease and grants one interval `{path, owner, grant_id, target_keys, expires_at}`. Re-read it before each write; never take over an expired or foreign lease; never stop servers or change checkout state. Stop on drift; post-write compensation must be packaged or returned, never invented. Checkpoint only observed results; on resume re-read remote state. Retry only when absence or safe idempotency is established, within `limits.max_retries` (0–3; default 1 when the binding gives no value). Keep failed and uncertain attempts in the [result](../templates/result.template.yaml); write only packaged output paths.
