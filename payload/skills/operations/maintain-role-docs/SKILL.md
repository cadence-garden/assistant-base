---
name: docs-role-maintain
description: >-
  Audit and propose updates to the documentation one role owns. Parameterised by
  role — there is one of these, not one per role. Level: L3.
---

# Maintain a role's owned documentation

## Metadata

| Field | Value |
|-------|-------|
| `level` | L3 |
| `compute` | drafting |
| `agent` | `{role}` — supplied by the caller |
| `owner_binding` | caller-supplied-role |
| `activities` | documentation |
| `status` | active |

Every role owns some documentation and is responsible for keeping it true. The
*procedure* for doing that is identical for every role; only the registry differs.
So this skill takes `{role}` and reads that role's own registry — there is one
template here, not one copy per role.

## Inputs

| Input | From |
|-------|------|
| `{role}` | The caller, or the invoked alias |
| `{role}` manifest → `documentation.maintained[]` | The deployment's documentation binding |
| `{role}` context doc | Same binding, when one exists |

## Steps

1. **Load** the role's manifest and its `documentation.maintained[]` registry.
2. **Audit each entry** — the path resolves, the content is complete, and
   `last_reviewed` is not stale against the deployment's review interval.
3. **Audit the role's slice** of any registry the role owns or contributes to:
   confirm the referenced content still matches the summary, and flag rows marked
   partial, stub, or stale.
4. **Propose** every change. This skill is **propose-only** — it never commits a
   documentation edit, because a doc the owner did not agree to is a doc nobody
   trusts.
5. **Report** — entries audited, proposals by document, and rows flagged by status.

## Role-specific additions

A role needing more than the above declares it in **its own manifest**, under
`documentation.audit_extras`, as named checks this skill runs after step 3.

That is the parameter. A role that needs a different *procedure* has not found an
extra — it has found a second skill, and source admission and the template tests decide whether
it earns one ([core-definition.md](../../../docs/process/core-definition.md)).

## Delegation

| Direction | Skill |
|-----------|-------|
| Called by | A multi-role documentation audit in an installed process package, or a role alias |
| Calls | Read actions only |

## Checklist

- [ ] Role resolved, and its registry loaded from the manifest
- [ ] Every `maintained` entry audited for path, completeness, staleness
- [ ] Owned registry rows flagged by status
- [ ] `audit_extras` from the role's manifest run
- [ ] Everything proposed, nothing applied

Context routing: docs-role-maintain.
