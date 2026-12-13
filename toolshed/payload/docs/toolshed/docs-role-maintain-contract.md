# docs-role-maintain · Communication Ticket


Skill: Assistant Base capability `docs-role-maintain` (definition, implemented in `@cadence-garden/assistant-base`; the assistant-base tools extend it with this contract and the Documentation Maintainer module)

The caller fills this card with the role, its manifest and maintained-document registry, the review interval, and any optional context or declared audit extras, and sends it to Documentation Maintainer. A card missing one of these required fields returns unexecuted with the missing field names. This is a definition; it establishes no runtime readiness and grants no authority.

### Human-readable request · caller fills

| Question | Information to provide |
| --- | --- |
| What is needed, and why? | The intended outcome of the documentation review and why it is needed now |
| What work does this concern? | The role, its manifest and maintained-document registry and the review interval, each linked with its revision |
| What may be done? | Read actions only, within the stated limits and declared audit extras; proposed changes are drafted, never applied |
| What answer is expected? | Audited entries, proposed changes by document and flagged registry rows, or the precise gap |
| Who receives the answer? | The named content owner or Assistant receiving the answer, and its checkpoint |

### Human-readable reply · receiver fills

| Question | Information to provide |
| --- | --- |
| What happened? | Result (including the explicit outcome), skipped work, block or failure in one clear sentence |
| What is ready? | The audited documents, proposed changes and flagged rows with descriptive evidence links; a proposal is not presented as an applied change |
| What remains unresolved? | Missing inputs, owner decisions and any partial results |
| Who does what next? | Named owner and next action, distinguishing a recommendation from an action already taken |

Every filled request and reply keeps this readable summary visible above its collapsed agent block. Explain the useful result first; identifiers and machine fields alone do not satisfy the ticket. The summary and structured fields describe the same scope and outcome; conflicting versions block acceptance until reconciled.

<details><summary><strong>Agent contract</strong> (fields, validation and callback)</summary>

## Request (IN)

Envelope per Request:

| Field | Requirement |
| --- | --- |
| `request_id` | Stable identity; replay keeps it |
| `upstream_request_id` | Original request, or explicit null for a root request |
| `initiator` | Exactly one Flow or Assistant, its reference and revision; a manual request is recorded as provenance of the Assistant that fills the card |
| `recipient` | Documentation Maintainer (`documentation-maintainer`) |
| `target_skill` | `{id: docs-role-maintain, revision, contract_revision}`, pinned |
| `preset_ref` | Caller-owned preset and revision |
| `operation_input` | Skill-specific fields below |
| `sources` | Exact document and evidence references, revisions and completeness limits |
| `authority` | Read actions only; no edit, commit, tracker or publication rights |
| `bounds` | `{budget, attempts, runtime_binding, fallback_owner}`, all finite and known |
| `callback` | Immediate return destination, original caller, expected OUT fields, allowed continuation per outcome |

Skill-specific `operation_input`, exactly the fields:

| Field | Requirement |
| --- | --- |
| `role` | Required role whose documentation is reviewed (supplies the perspective, not execution rights) |
| `registry` | Required role manifest and maintained-document registry, with revision. The registry names the documents in scope and their owners; absent means `blocked` |
| `review_interval` | Required review interval or revision range |
| `context` | Optional supporting context, such as a concern to check or governing decisions; it informs the review but is not evidence on its own |
| `audit_extras` | Optional named checks declared in the role's manifest |

The return destination and provenance come from the envelope's `callback` and `initiator`; they are not repeated here.

## Callback (OUT)

Callback per the Callback contract. The readable reply above precedes these fields.

| Field | Content |
| --- | --- |
| `outcome` | `complete`, `partial`, `blocked` or `failed`, supported by observed evidence |
| `findings_by_document[]` | Per document: `checked` or findings; passages, proposed wording, reason and evidence reference per proposed edit |
| `flagged_registry_rows[]` | Row, status (`partial`, `stub`, `stale`, `missing_section`, `unresolved_path`, `owner_mismatch`) and evidence (path, last change, revision) |
| `audit_extras_results[]` | Result per declared extra |
| `owner_decision_gaps[]` | Questions only the content owner can decide, with evidence |
| `invalid[]` | `invalid_input:<reason>` items returned untouched |
| `recovery` | Partial results, checkpoint, missing inputs, next owner, wake condition |

Routing: **accepted** (complete OUT; the content owner decides each proposal; publication only through Publisher on the owner's authorized request), **blocked** (missing fields or registry, pending owner, no dependent effects), **failed** (observed error, partial results, safe checkpoint).

## Validation

- Before effects: the required fields above are present; the registry loads; the documents it lists are readable; authority is read-only. Only a missing or invalid field of this contract blocks; a request that fills exactly these fields is executed.
- Before return: each registered document in the review interval has a result; each proposal cites evidence; nothing was applied.
- Duplicate or delayed replies reuse the saved disposition. Urgency grants no authority. Selection of documents and schedules belong to the caller.

## Caller presets

Callers own and fill their presets; plant-specific specializations are supplied by the consuming plant.

</details>
