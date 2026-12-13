# Development publication case (`development-ship`)

Case of [publication-execute](../SKILL.md), loaded from Publisher, never from the caller's role or product history. The caller owns implementation, browser verification, readiness, evidence judgments, scope, linkage policy and status.

**Formatting.** Format only supplied verified facts into the caller's accepted PR and comment templates; uncertain or missing facts return to the caller. Optional drafting stays local ([publication-draft](../../publication-draft/SKILL.md)) and returns for caller acceptance.

**Test Plan.** Preserve the complete caller-supplied Test Plan and every acceptance-criterion and material-comment check with its supplied result and provenance. `[x]` only where the caller's accepted evidence proves the whole item issue-free; otherwise `[ ]` with reason, checked portion, limits and next step directly underneath. A source link never replaces the full checklist.

**Effects.** For every authorized target: create or reuse the exact **draft** PR, publish its prepared description, upload and attach only caller-provided screenshots, post the full separate Test Plan comment. Every PR description carries its source issue URL in the caller-selected Resolves/Closes format; never infer a keyword mapping or change closure policy. Targets and bases come only from the package. When the caller separately accepts the final issue handoff, publish that exact comment with all PR/base references, Test Plan links, coverage and linkage outcomes. Preserve earlier merged/closed PR history and unrelated human content. One request and callback per parallel PR; reuse the matching receipt on replay.

**Actions of this context** (sequential operations of the same actor and ledger, not new delegates or catalog capabilities):

- `delivery-dev-pr-open` — only the accepted `change.create` with guards, exact repository/head/base and committed revision, title/body, draft flag, source issue identity, stable output selector, bindings and digest. Read the selector and dedupe results; reuse the matching draft at the expected revision (never replace a merged/closed attempt); create only when the absence guard proves the output missing; read back identity, URL, head/base, revision, draft state and body hash. No staging, commit, push, comment, upload, linkage, status or ready transition.
- `pr-ready-for-review` — only the accepted `change.ready_for_review` on one exact pull request at its expected head; contract [below](#pr-ready-for-review). No create, push, comment, upload, reviewer, label, body, linkage, status, merge or close.
- `delivery-dev-pr-verification-publish` — after the PR exists: reconcile PR/comment/upload selectors; upload declared screenshots with `evidence.get` attachment mode; update the body; create or update the full Test Plan comment once under its stable identity; read back body, comment and embedded images. No capture, functional testing, content judgment, repository mutation, linkage/status or nested delegation.

Once adoption of [crud-pull-request](../../../crud/crud-pull-request/SKILL.md) is accepted, `change.create` and `change.update` run as package steps through it; uploads and comments stay here.

**Never:** capture screenshots, functional verification, staging/commit, status change, a ready transition other than `pr-ready-for-review`, merge, close, infer completion of the caller's work item, upgrade coverage or close the parent. Return precise partial receipts; partial work stays draft. The caller completes its own task.

## `pr-ready-for-review`

Marks one caller-named draft pull request ready for review. The caller decides readiness and grants the action; Publisher only performs and verifies the transition. Same caller and authorization rules as `delivery-dev-pr-open`: the action is in `caller.permitted_actions`, mapped in the frozen binding snapshot, guarded by `env.check_auth` for the bound account and the caller's lease.

| Contract | Value |
| --- | --- |
| id | `pr-ready-for-review` |
| package action | `change.ready_for_review` |
| target | `{scope: target, kind: change, repository: <bindings.target_repository>}`; `target_id`: exact pull request number |
| arguments | `expected_head_sha`: exact 40-hex commit the caller accepted |
| binding | `mappings[operation: change.ready_for_review]` in the consuming plant's target binding (preferred, fallback, verification); never a command from package text |
| guards | `env.check_auth`; `change.get` expecting `{state: open, merged: false, head_sha: <expected_head_sha>}` |
| write | exactly one: the bound ready-for-review call |
| verify | `change.get` expecting `{is_draft: false, head_sha: <expected_head_sha>, state: open}` |
| receipt | `{pr_url, head_sha, state, is_draft, result: ready\|unchanged\|blocked, reason}` |

Procedure: re-read the pull request; refuse on any mismatch below; otherwise mark it ready through the bound mapping; read back that `is_draft` is false at the same head; return the receipt. Reviewers, labels, assignees, title, body, base and comments stay untouched.

| Case | Observed before the write | Write | Operation status | Receipt `result` / `reason` |
| --- | --- | --- | --- | --- |
| ready | open, draft, head = expected | one | `verified` | `ready` / `null` |
| head-mismatch | head ≠ expected | none | `not-started` (guard mismatch, package `blocked`) | `blocked` / `head_mismatch` |
| already-ready | open, not a draft, head = expected | none | `verified` | `unchanged` / `already_ready` |
| closed | closed, not merged | none | `not-started` (guard mismatch, package `blocked`) | `blocked` / `closed` |
| merged | merged | none | `not-started` (guard mismatch, package `blocked`) | `blocked` / `merged` |
| readback-mismatch | write accepted, read-back still a draft or head moved | one | `uncertain` | `blocked` / `readback_mismatch`; no retry without proof |

The Assistant Base `validate-publication-package.py` admits `change.ready_for_review` from Assistant Base 0.1.27, so a package carrying it validates like any other action (see the [package contract](package-contract.md#trust-and-immutable-inputs)); never work around the validator.
