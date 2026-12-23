---
name: publisher-target-setup
description: Learn how to publish to a target and keep the garden's Publisher bindings (`.cadence/publisher/bindings/`) and the consuming plant's target binding current; selected at first use, on a binding gap or failure, on a stale register row, when a caller reports a tool or convention change, or to learn a missing method (reason `learn`) by discovery from the connected tools, official documentation and project knowledge, asking only for access or a decision the run cannot get.
---

# Maintain the Publisher target binding


Card: [ticket.md](ticket.md)
Owner: Publisher (`publisher`)

Publisher Skills describe operations abstractly; a binding maps them to the connected tool. Bindings are generic records (target, method, format, status, evidence; schema `cadence-publisher-binding-v1` of assistant-base) kept in the garden at `.cadence/publisher/bindings/<id>.yaml`, a protected folder that package updates and migrations never overwrite. The protected `.cadence/publisher/` area also holds the garden's private-terms list `.cadence/publisher/private-terms.yaml` (read by publication-execute's mandatory egress leak check; shape in its [example template](../publication-execute/templates/private-terms.example.yaml)) and the write trail `.cadence/publisher/write-trail.jsonl`; this Skill never reads terms into a binding, a question or a result, and never publishes the list. The provider is data in the record, never prose in a role. The consuming plant supplies the binding at installation; this Skill keeps it current. Owned by Publisher, not Instance CRUD, because it also serves document persistence, drafting and the package executor.

## Metadata

| Field | Value |
| --- | --- |
| level | L3 |
| compute | work class `mechanical` · model class `standard` · effort `low`; no automatic escalation |
| owner | `publisher` |
| execution | `bounded-role-dispatch`, native profile `publisher`, inside the caller-granted write interval |
| status | `candidate` |
| execution_contexts | none (binding maintenance; no caller publication context) |

## Inputs and prerequisites

IN (from the card): `reason` `first-use|gap|change|stale|learn`; for `learn` also `blocked_request_id` (the card Publisher blocked) and `supplied` (the provider details the caller holds and the bindings the Gardener knows: calls or endpoints, repositories, boards, field and option ids, label names; never credentials); `observed` (failing operation and error class, stale register row, or change description); `scope` (project, board, repositories, tools to probe); `authority` for the binding Doc update; finite `limits`. The current binding (shape: [templates/target-binding.template.yaml](templates/target-binding.template.yaml)) is read first.

Missing `reason`, `scope`, `authority` or `limits` returns `blocked` naming the fields; nothing is written. Configuration is not proof of live access.

## Procedure

**Learning a method (`learn`).** Publisher is the sole writer, so a missing or failed method is fixed here, never by the requester. Inside an accepted publication run, the run's scope, authority and limits cover this learning: no separate card is needed. In this order:

1. **Discover.** Read, without writing, what is at hand: the connected tools and their schemas, the service's official documentation, the project's knowledge and existing bindings, and any `supplied` path from the requester or the project assistant. Choose the method from these sources.
2. **Ask only what the run cannot get.** When access is missing (the user signs in or connects a server in their own tools) or a decision is reserved, ask for exactly that through Publisher's question path, never for credentials and never for a method the sources give. A target, account or effect that the run does not name is not a method: return it to the caller, who sends its own card.
3. **Record** the binding with `learned_from: requester|gardener|user` (who supplied the path; a method found by discovery records `requester`, the run that authorized it) and `status: unverified`, check it with `node <assistant-base root>/bin/cadence-assistant-base.cjs python <assistant-base root>/payload/scripts/validate-publication-contract.py binding <file>` (Python 3.11+ with PyYAML, resolved by Assistant Base), write it to `.cadence/publisher/bindings/<id>.yaml` (a local garden file), and return `retry: {request_id}`. Publisher re-runs the blocked request under the same request ID and dedupe key.
4. **Verify.** The first write through the binding that is read back turns it `verified` with that evidence (`remote_ref`, `readback_sha256`); a `carried` binding is upgraded the same way. A failed verification turns it back to `unverified` and starts this flow again.
5. **Reuse.** A verified or carried binding is used without asking. A question comes again only for missing access, a reserved decision or a target the run does not name.

A supplied path that conflicts with a verified binding, names a credential or cannot be read back returns `blocked` to the requester; a learned method never authorizes the requester to write, never adds a target, account or effect, and never works around a refusal. For a tracker target, also map the path in the target binding's `mappings` with its `source` and an `unverified` register row (step 5 below).

1. **Inventory tools** actually exposed to the executing agent (connectors, CLI, APIs, browser): operations supported, required access, verification method, observed limitation.
2. **Probe read-only** per operation class (auth status, item read, field list). **No test writes anywhere**. A write capability is verified only by a real-run receipt (for example a saved comment or field-write ID), recorded as its verification source; otherwise it stays `unverified`. Classify each failure as absence, authentication, transport, rejection or denial; never evade a denial.
3. **Study conventions** defined by the consuming plant: board fields and options, views, hierarchy and description rules, work-item structure, the plant's workflow, gated and owner-set field lists, labels, issue/PR templates (inventory via the consuming plant's `crud-issue-templates` capability, resolved through the installed catalog), hard-won environment rules.
4. **Map** every abstract operation of the Publisher and Instance CRUD Skills to a preferred tool and call, a fallback and its verification read, including `change.create`, `change.update` and `change.review` of [crud-pull-request](../../crud/crud-pull-request/SKILL.md) and Publisher's `change.ready_for_review` (with a `change.get` read that exposes `is_draft`). Record a reviewer identity, distinct from the author, only if the consuming plant supplies one; without it `review.submit` returns `not_configured` and the review stays blocked as a reported gap — not a setup gap.
5. **Save** the binding Doc through Instance CRUD (preset `publisher-binding-save-v1`): the consuming plant's aligned `crud-issue-doc` specialization when installed, otherwise `item.update` through [crud-instance](../../crud/crud-instance/SKILL.md); accepted body and digest, expected `updated_at`, byte-exact read-back. Record date, real-run receipts, owner, next verification and limitations; never store credentials.
6. **Return** the saved revision, register rows, changed mappings and gaps to the caller.

```mermaid
flowchart TD
  A["Card: reason, observed, scope, authority, limits"] --> B{"Required fields present?"}
  B -->|No| X["Blocked: name the fields"]
  B -->|Yes| C["Inventory tools; read-only probes"]
  C --> D["Study plant conventions and templates"]
  D --> E["Map abstract operations to tools"]
  E --> F["Save binding Doc via Instance CRUD; read back"]
  F -->|Drift or uncertain| U["Return to caller; reconcile first"]
  F -->|Verified| Z["Return revision, register, mappings, gaps"]
  X --> Z
  U --> Z
```

**Shared guards for every Publisher primitive:** exact accepted payload with a separately trusted digest; account/target pairing rechecked before every write; caller lease re-read before each write, never taken over; declared current-state guard per target; stable dedupe key per logical write; one bound mutation per operation; exact read-back; an uncertain write is reconciled by read-back before any retry within the caller's limit (0–3); changed remote state returns to the caller.

## Effects and completion

OUT: `binding` (for `learn`: the garden binding id, status and `learned_from`); `binding_revision` (saved, read back); `retry` (for `learn`: the blocked card's request ID, re-run by Publisher); `register[]` rows (interface, operation, environment, checked date, verification source = real-run receipt, limitation, owner, next verification); `mappings_changed[]` (abstract operation → tool); `gaps` (unresolved or unverified capabilities). The only external effect is the binding Doc save; the garden binding file is local work. Completion requires the byte-exact read-back of the saved Doc.

## Owner handoffs

| Situation | Who / which Skill |
| --- | --- |
| Saving the binding Doc | Instance CRUD → `crud-issue-doc` specialization if installed, else [crud-instance](../../crud/crud-instance/SKILL.md) |
| Template inventory | Instance CRUD → the consuming plant's `crud-issue-templates` capability |
| Tool or convention change needs approval | Consuming plant's configuration owner, or the deployment's `bindings.unresolved_owner` (Base Assistant callbacks) |
| Missing authority, ambiguity or drift | The calling Assistant |
| `learn` that discovery cannot finish | Missing access or a reserved decision: the user, through Publisher's question path, for exactly that; a target, account or effect the run does not name: the caller, with its own card |

## Recovery

A failed or uncertain save keeps the previous binding revision authoritative; read back before any retry and never overwrite a newer revision. A replayed card with the same request ID reuses the saved result. Credentials found in a source are never copied.

## Caller presets

Callers own and fill presets; this Skill keeps only a reference. Same-owner presets: receives `publisher-binding-refresh-v1` (from other Publisher Skills); uses `publisher-binding-save-v1` in step 5.
