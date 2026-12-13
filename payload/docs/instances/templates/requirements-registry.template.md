---
instance:
  id: requirements-registry
  type: registry
  layer: project_config
  generated_from: docs/instances/templates/requirements-registry.template.md
---

# Requirements registry

> Consumer-owned requirements and evidence. New records start unchecked; this
> template does not certify configuration, access or runtime readiness.

| Id | Requirement / consumer field | Affected capabilities | Observation | Satisfaction | Evidence / next action |
|----|------------------------------|-----------------------|-------------|--------------|------------------------|
| {R1} | {required fact and scoped field} | {roles / selected capabilities} | unchecked | unresolved | {source to inspect or decision needed} |

Observation: `unchecked` (not read), `checked_present`, `checked_absent` (successful
complete-enough scoped read found no value), or `inaccessible` (denied, failed or
incomplete read). Never turn access failure into absence. Satisfaction is separate:
`unresolved`, `configured` (accepted values present), `verified` (the required
operation passed in its recorded scope), or `not_applicable` with a reason.
Configured values can remain unchecked for access; file presence is not readiness.

For each check, retain scoped evidence:

| Requirement | Source / field / target | Intended / observed account | Operation | Result / completeness | Checked at | Evidence reference |
|-------------|-------------------------|-----------------------------|-----------|-----------------------|------------|--------------------|
| {R1} | {scope} | {account IDs or unknown} | {read / permission inspection / selected check} | {observed result; limits} | {timestamp or unknown} | {safe receipt location} |

Never include tokens or credentials. Read access does not prove write permission;
permission does not authorize a business write. Unchecked timestamps and identities
remain unknown. Keep the proposed verification method separate from actual evidence.

Preserve existing records on reconciliation. A separately requested migration may
map legacy fields while retaining original text/evidence; old `missing` or
`provided` labels alone cannot establish checked absence or verified access.
