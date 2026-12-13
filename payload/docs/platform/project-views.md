# Selected project views through consumer workspace setup

The consumer workspace’s existing `/plant` selects the views and stores project bindings, driver
code, scoped policy and durable receipts. Plant supplies the provider-free
`scripts/lib/project-view-contract.cjs` API. This API does not prescribe a view
count, migrate issues, remove board members or delete views. Profile examples are
candidates, not mandatory deployment instructions. Multi-repository orchestration
is outside this contract: each invocation selects one repository and one board.

## Version 1 API

`planViews({scope, inventory, definitions, receipts = []})` is pure. Scope has exact
nonempty `project`, `provider`, `account`, `repository`, `board` identifiers.
The repository is one normalized `owner/name` with letters, digits, dot, hyphen
or underscore in each component; whitespace, unions and filter syntax are invalid.
Inventory requires `apiVersion: 1`, exact `scope`, literal `complete: true`,
`fieldsComplete: true`, `evidenceRef`, `fields: [{id}]` and `views`.
Every view is `{id, name, layout, filter, visibleFieldIds}`. Drivers read every
page and fail on denial, ambiguity or truncation. Empty results require successful
complete reads. Supported normalized layouts are `table`, `board`, `roadmap`.

Definitions contain `key`, `decisionRef`, optional explicitly mapped `viewId`,
`name`, `layout`, `filter`, `visibleFieldIds`. All visible fields must exist.
Unknown properties, including grouping/sorting, are unresolved requirements.
By default, filters must start with the exact `repo:<selected repository>` conjunction.
This intentionally bounded filter subset rejects unions (`OR`), parentheses,
newlines and additional repository qualifiers. A driver must not remove or widen
the repository constraint without the explicit per-view board-scope contract below. Project-specific names and semantic queue definitions
remain in the consumer workspace; the API never infers a mapping from equal display names.

A plan returns `operations`, stable `bindings`, `unresolved` and a content
`fingerprint`. A missing mapped ID blocks recreation. Names colliding with existing
unmapped views require an explicit choice. Unselected views remain untouched.
Receipts supplied to planning must come from the trusted consumer workspace store; they may
resolve an earlier created ID, but cannot authorize a new operation.

`applyViewPlan({plan, adapter, authorize, saveReceipt})` reads current inventory,
rejects drift and calls only injected provider functions. The adapter exposes
`apiVersion: 1`, `inventory(scope)`, `create(request)` and `update(request)`.
Requests carry scope, key, viewId, exact definition, stable requestId and
expectedInventoryFingerprint. Create returns `{id}`. Update changes only the
four supported properties of that exact ID. Provider drivers translate layout
enums and field identities; they must preserve all other view properties.

`authorize({...request, operation: 'create' | 'update'})` must return literal
`true`; existing scoped user authority and platform rules own this decision.
`saveReceipt(receipt)` must durably save each receipt and return literal `true`.
The storage implementation must preserve earlier receipts and fail on persistence
errors; in-memory success is insufficient for live execution. No provider write
starts until its intent receipt is persisted. A created ID is persisted before
any filter update. The returned receipts also support diagnosing partial outcomes.

## Partial writes and safe re-entry

Creation deliberately has two steps because some providers cannot set filters
on create. First create the selected name/layout/visible fields with an empty
filter, immediately persist its ID, then set the exact scoped filter and read back
the full inventory. The temporary unfiltered view is a partial result, never a
verified workflow view. If even this temporary exposure is unacceptable, the
selected provider route is unsupported; do not pretend creation is atomic.

Every postwrite comparison permits only the intended change. Other field/view
drift stops execution. Before each write, authorization and a fresh inventory guard
are required. These checks do not create a provider-side transaction: drivers must
enforce any required atomic guards or a verified shared writer lock. Changes
racing after the final guard can only be detected by readback when the provider
has no compare-and-set facility. The helper never retries provider writes itself.

On partial or uncertain results, save the receipt, repeat inventory and replan. A recorded
created ID resumes with update; an exact saved view needs zero provider writes.
A create intent without a returned/persisted ID blocks automatic creation until
the caller reconciles the remote identity and explicitly maps it. Never adopt a
same-name view as proof that an uncertain create succeeded. An uncertain update
can recover through fresh inventory and the known ID. Human drift must be reviewed
before selecting an updated definition; a stale plan cannot override it.

Readiness labels and view memberships are separate from view deployment. The
selected process declares its readiness transitions independently of view membership; this API does not create labels,
reclassify issues or silently execute a readiness transition.

## Acceptance

Contract tests with synthetic drivers
exercise admission, scoping, stable IDs, drift, partial writes and zero-write
reruns. Consumer setup acceptance separately invokes `/plant` against the reviewed
installed package and selected provider; verifies actual saved names, layouts,
filters and visible field IDs; checks unrelated views and issue memberships remain
unchanged; and reruns to confirm no duplicates or mutations. Neither passing unit
tests nor API availability establishes live write permission or acceptance.

## Explicit board scope and configured iteration calendars

A user may explicitly select a board-wide view instead of the default repository
conjunction. Its definition then supplies `filterApproval` with `scope: board`,
a durable `decisionRef`, and `exactFilter` equal to the approved provider rendering.
The plan fingerprints that selection and passes it to the authorization callback.
This per-view exception does not widen the target board/account, change other
views or approve arbitrary later filter edits. Without it, the original bounded
repository filter rule still applies. `requiredFieldIds` lists additional fields
used by the filter; missing IDs block planning independently of visible columns.

Keep semantic rules in project configuration. For example, Backlog can mean
`(open OR current iteration OR previous iteration) AND not Epic`. The consumer workspace driver
renders that Boolean expression using explicitly bound provider field/type IDs
and labels; never copy one provider's literal syntax to another. Verify the saved
rendering and its actual field bindings. A successful string save alone does not
prove equivalent semantics on a different provider.

`scripts/lib/project-iteration-contract.cjs` adds bounded iteration provisioning.
`planIterationField` accepts explicit scope, complete view/field inventory, a
selected definition and durable receipts. The definition supplies key, name,
decisionRef, optional fieldId, duration (explicitly selected by the process), and
explicit titled iterations with ISO startDate and duration. Dates and overlap are
validated. An existing same-name field is not automatically adopted; map its ID
explicitly. A conflicting existing calendar remains unresolved, never overwritten.

`applyIterationFieldPlan` uses the same inventory guard, authority and durable
intent/readback discipline, calling only the injected `createIterationField`.
It adds one field without touching issues, options, views or other fields. Lost
responses require identity reconciliation before retry. A verified field returns
its ID; save it in the consumer workspace, refresh taxonomy evidence, then replan dependent views.
The view and field operations are separate checkpoints, not one transaction.

`resolveIterations` accepts the configured iteration calendar and an explicit
project-local ISO date. Current/previous follow real intervals, including gaps;
no hardcoded two-week arithmetic or machine-clock inference is used. Process-defined calendars are supported by the neutral contract. The GitHub driver
reads active and completed iterations together. Generating future schedules,
changing existing calendars and assigning issues to iterations are outside this
additive setup operation. Request the anchor/date when unresolved; don't invent
it from the current weekday or use default duration as approval of a start date.

## Backlog grouping default

Initial Backlog setup and every reconciliation include a presentation checkpoint
using `planBacklogGrouping({view, fields, bindings, choice, capabilities})`.
The selected process supplies an explicit project `choice`; no iteration grouping
is required by the foundation. The consumer workspace binds the logical field to a provider identity. Missing
binding, wrong iteration type, unavailable observation or write capability is an
explicit unresolved requirement. Never add provider names or IDs to the default.

An explicit project choice takes precedence, including `null` for no grouping or
another logical field. Preserve it on rerun. Existing different grouping without
recorded provenance requires a decision; the default cannot silently reset it.
A matching grouping and verified unassigned-last position yield zero operations.
Where order cannot be set or read, report that gap separately from verified grouping.
The planner returns desired state and operations only: provider execution needs
its own reviewed capability, scoped authority and readback. The four-property
view writer does not execute these presentation operations. A native UI operation
must be reported as that route, not as API automation.

## Declared preset mechanics

Provider field and label engines accept immutable declared specifications and source
references through `createFieldPreset` and `createLabelPreset`; they supply no process
names, taxonomy or calendar. Apply resolves independent source authority, replans from
complete current inventory, checks fingerprints, persists intent and verifies readback.
`createViewReplacement` requires a declared compiled verifier. Staged replacement
checks captured presentation and mandatory declared policy before deleting explicitly
authorized old identities, then rechecks fresh staged evidence for each deletion;
partial presentation remains a gap, never verified completion.

For ordinary view apply, resolve `sourceRef` through `resolveViewContract` and return
confirmed scope/definitions and optional `viewOrder`. A declaration requiring exact
order sets `viewOrderRequired: true`; package names do not infer that policy. Missing
source, recomputed forged operations, inventory drift and source changes block dependent
writes. Plan generation or provider success alone does not establish the intended view.

An independently resolved `presentationOrderExceptionRef` covers only observed
same-set permutations of visible/exposed field order. Missing/extra columns, grouping,
unknown metadata and unmet process conditions remain blockers. Exception handling
projects only those two accepted order permutations for policy verification, retaining
actual observed gaps in the result. Diagnostic callbacks cannot waive policy failures.
