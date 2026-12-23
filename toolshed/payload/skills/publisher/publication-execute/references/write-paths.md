# Publication paths: every outward write goes through Publisher

Reference for [publication-execute](../SKILL.md) and
[publisher-target-setup](../../publisher-target-setup/SKILL.md).
It applies the publication contract of assistant-base
(`docs/process/publication-contract.md`).

A **publication** is any action that creates, changes, sends or removes content outside the
assistant's own workspace, through any interface (CLI, API, MCP, browser). Publisher alone performs
publications; every other Assistant, the Gardener included, sends Publisher a publication request.
Reading stays free for every role, and so does local work: the garden's files and local commits. A
push to a remote is a publication. The scope follows from that property alone: a tracker comment,
a document, an email draft or a social post are illustrations, never a closed list.

## What a requester sends

One publication request per logical change (schema `cadence-publication-request-v1`): the content
with `{{media:<id>}}` placement markers where media belong, the attached media (any file type), the
format rules (the template or format contract with its required sections, labels and fields), the
target binding id or a plain description of the destination, and the authority reference. The
requester owns *what* and *in what shape*; Publisher owns *how to write to the target*. The requester
never runs a write command, never fills an Instance CRUD card and never keeps another write route.

## Rendering a request

1. Run `node <assistant-base root>/bin/cadence-assistant-base.cjs python <assistant-base root>/payload/scripts/validate-publication-contract.py request <request>`. Any error
   (`marker_without_media`, `media_without_marker`, `duplicate_marker`, a hash mismatch,
   `missing_section`, `section_order`, `missing_field`, `unknown_label`, `secret_in_request`) goes back
   to the requester exactly as reported. Publisher never guesses, completes or reorders content.
2. Run the mandatory [egress leak check](../SKILL.md#egress-leak-check-mandatory) against the
   garden's `.cadence/publisher/private-terms.yaml`. Only `clear` continues, and its receipt goes into
   the trail entry; any other result stops the publication, appends a `blocked` trail entry with term
   ids only and raises a red signal to the coordinator. Nothing in the request can skip this step.
3. Resolve the binding. Render the content in the binding's `format.markup` and follow the template
   exactly.
4. Place media in the order of the returned placement plan, each at its own marker, never collected at
   the end. `inline-upload`: upload the medium through the binding, then replace its marker with the
   embedded reference the target returns. `attachment`: attach it and replace the marker with the
   attachment reference. `link`: publish the medium where the binding says and replace the marker with
   its link. `unsupported`: return `blocked` with that reason; never drop or move a medium.
5. Publish, read back, compare with the rendered bytes, and append the write trail.

## Bindings

A binding is a generic record (schema `cadence-publisher-binding-v1`): target (kind, destination,
provider identifiers), method (interface `cli|api|mcp|browser`, the exact operation per intent and
the verifying read), format (markup and how media are carried), status and evidence. The provider is
data in the record, never prose in a role. Bindings live in the garden at
`.cadence/publisher/bindings/<id>.yaml`, a folder that package updates and migrations never
overwrite. The protected `.cadence/publisher/` area also holds the garden's private-terms list
(`private-terms.yaml`, read by the egress leak check) and the write trail. Bindings hold references
only: no tokens, passwords, keys or cookies. Authorization stays with the user's own tools and
sessions; Publisher never handles credentials.

- `verified`: a write through it was read back; reuse it without asking.
- `carried`: brought over from earlier working knowledge (for example by a migration); use it without
  asking, and the first verified write upgrades it.
- `unverified`: just taught; the first verified write upgrades it, a failure returns the learn flow.

A tracker target resolves to the tracker vocabulary below and an execution package. Any other target
runs `method.operations[<intent>]` through its interface and proves it with `method.verify`.

## Tracker write classes

| What the role needs | Package action | Instance CRUD Skill | Binding keys Publisher reads | Verification read |
| --- | --- | --- | --- | --- |
| Create a work item of any type, including a Bug | `item.create` | the plant's `crud-issue-<type>` when listed, else crud-instance | tracker repository, issue types, labels, default assignee, board auto-add | `item.get`: title, body, type, labels, entry status |
| Update an item body, title or fields | `item.update` | crud-instance; fields → crud-item-field | field ids and option ids, owner-set fields | `item.get`: body hash, exact field values |
| Move an item on the board | `item.set_status` | crud-item-field | Status field id and option ids, workflow fields | `item.get`: status |
| Close or reopen an item | `item.close` / `item.reopen` | crud-instance | close reasons | `item.get`: state |
| Link a sub-issue, parent, blocker or duplicate | `item.link` | crud-instance | relation mapping (native sub-issues when bound) | `item.get`: links |
| Add an item to a board | `board.add_item` | crud-instance | board (project) id | `item.get`: boards |
| Comment on an item or pull request | `comment.add` / `change.comment` (and their updates) | crud-comment | marker namespace | comment list: exact body |
| Add or remove labels | `item.tag`, `change.tag_add`, `change.tag_remove` | crud-instance | existing label names | `item.get` / `change.get`: labels |
| Create missing labels | `taxonomy.ensure_labels` | crud-instance | repository | `taxonomy.list_labels` |
| Assign | `item.assign` | crud-instance | default assignee | `item.get`: assignees |
| Open or update a pull request | `change.create` / `change.update` | Publisher (`development-ship`) | target repository, author account | `change.get` |
| Mark a pull request ready | `change.ready_for_review` | Publisher | ready mapping | `change.get`: `is_draft` |
| Review a pull request | `change.review` | crud-pull-request `review.submit` | reviewer identity (distinct from author) | complete reviews |
| Merge an approved pull request | `change.merge` | crud-pull-request `change.merge` | merge method, required checks | `change.get`: merged at head |
| Publish a release | `release.create` | crud-instance (resource `release`) | release repository; pre-release → `next` dist-tag | `release.get`: tag, prerelease, body |
| Persist a document | — | [document-persist](../../document-persist/SKILL.md) | document adapter | byte-exact read-back |

## Learning a missing path

1. Publisher has no usable binding for the target or intent, or a binding fails. It publishes nothing yet and
   starts [publisher-target-setup](../../publisher-target-setup/SKILL.md) (`learn`) inside the same run: it reads,
   without writing, the connected tools and their schemas, the service's official documentation, the project's
   knowledge and existing bindings, and any path the requester or the project assistant supplied, and chooses the method.
2. It asks only what the run cannot get: missing access (the user signs in or connects a server in their own
   tools) or a reserved decision, through its normal question path. Credentials never pass through Publisher.
3. A target, account or effect that the run does not name is not a method: it returns to the caller for its own
   card. `blocked` with `learn_request {request_id, intent, target, missing[]}` comes only when discovery ends
   without a method, or access, a reserved decision or such a target is missing.
4. Publisher records the binding through [publisher-target-setup](../../publisher-target-setup/SKILL.md)
   (reason `learn`, `learned_from: requester|gardener|user`, status `unverified`), re-runs the blocked
   request under the same request ID, reads the result back and stores the binding as `verified` with
   that evidence.
5. The next publication to that target reuses the binding without asking. A question comes again only for
   missing access, a reserved decision or a target the run does not name. A learned method never lets the
   requester write, never adds a target, account or effect, and never works around a refusal.

## Host baseline

A garden's runtime permission baseline lists read commands only. Write-capable commands and tools are
not pre-approved for any Assistant; Publisher's runs are the only ones that issue them, and the
[write trail](write-trail.md) records each of them.
