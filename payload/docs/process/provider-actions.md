---
instance:
  id: provider-actions
  type: process
  parent: process-definition.md
---

# Provider actions — the tracker abstraction

> **Rule:** [`deployment-bindings.md`](../../instructions/deployment-bindings.md) § Commands are bindings too
> **Bound by:** `provider_actions` in the active deployment
> **Schema:** [`tracker.schema.yaml`](../../schemas/tracker.schema.yaml)

`tracker.schema.yaml` opens by calling itself a *provider-agnostic work-item
backend*. This file is what makes that true: the set of actions a skill may
perform on the tracker, named by **what they do**, never by which tool does it.

A skill names an action. The deployment binds that action to a command. Point
Cadence at a different tracker and only the binding changes.

> **Publisher is the sole writer.** A publication is any action that creates,
> changes, sends or removes content outside the assistant's own workspace, through
> any interface; the [publication contract](publication-contract.md) defines it,
> the request every caller prepares and how Publisher learns targets. This
> vocabulary is the tracker adapter of that contract. Every action below that
> changes provider state (marked **W**) is executed only by Publisher
> through its executor Instance CRUD. Any
> other role or skill names a **W** action only inside a publication request to
> Publisher, never as a step it performs. Read actions stay available to every
> skill. When Publisher returns a gap, the requester or the Gardener supplies what
> it knows, Publisher asks the user only when no assistant knows, then stores the
> verified binding and retries. The caller never writes itself, and no skill keeps
> any other write route.

## Why a contract and not one file per action

Per-action files invite skills to bypass the abstraction. When each primitive file declares a `Tool:` line naming the GitHub CLI and defaults the repository to one project, the abstraction exists in the name only — and skills reasonably bypass it, because calling `gh` directly does the same thing in fewer steps.

One contract also survives the Not duplicated [admission test](core-definition.md): twenty
near-identical action files are the near-duplicate group that
the product workspace validator detects as template overlap.

## The actions

Actions take the relevant item, change, branch or evidence identifier and resolve
repository, board and field IDs from the selected deployment. Skills do not pass
ad hoc repository overrides. Item actions use the tracker; change, branch and
evidence actions use the explicit target binding when configured, otherwise the
tracker repository. Cross-repository links retain the full source-item URL.

### Work items

| Action | Does | Returns |
|--------|------|---------|
| `item.get` | Read one item — body, type, status, fields, labels | The item |
| `item.children` | Read direct child relationships, with complete pagination | Child items or identifiers |
| `item.parent` | Read the parent relationship when available | Parent identifier or null |
| `item.list` | Read items matching a filter (status, type, label, assignee) | Items |
| `item.create` **W** | Create an item of a given type | New item id |
| `item.update` **W** | Change title, body, or fields | Updated item |
| `item.set_status` **W** | Move an item to a status | Updated item |
| `item.tag` **W** | Add or remove labels | Updated item |
| `item.assign` **W** | Set assignees | Updated item |
| `item.link` **W** | Relate two items (parent, blocks, duplicates) | Link id |
| `item.link_milestone` **W** | Attach an item to a milestone or iteration | Updated item |
| `item.close` **W** | Close an item with a reason (`completed`, `not_planned`, `duplicate`) and a saved transition reference | Updated item |
| `item.reopen` **W** | Reopen a closed item with a saved transition reference | Updated item |
| `board.add_item` **W** | Add an existing item to a board | Board item id |

### Comments

| Action | Does | Returns |
|--------|------|---------|
| `comment.list` | Read an item's comment thread in order | Comments |
| `comment.add` **W** | Post a comment | Comment id |
| `comment.update` **W** | Edit a comment this system authored | Comment id |

### Change requests

The unit a tracker uses for proposed changes — pull request, merge request,
changeset. Named `change` so no provider's word wins.

| Action | Does | Returns |
|--------|------|---------|
| `change.list` | Discover existing changes for a stable request or head branch across states | Changes with identifiers, state and URLs |
| `change.list_queued` | Discover open changes carrying a configured queue label, with complete pagination | Change identifiers, URLs and ordering timestamps |
| `change.update` **W** | Update an existing change authored for the request | Updated change |
| `change.create` **W** | Open a change request, optionally as a draft | Change id, url |
| `change.get` | Read a change — state, branches, body | The change |
| `change.diff` | Read the change's diff | Diff |
| `change.comment` **W** | Comment on a change | Comment id |
| `change.comment_update` **W** | Edit a change comment this system authored, preserving its identity | Updated comment id and body |
| `change.tag_add` **W** | Add one target-repository change label without replacing other labels | Updated change |
| `change.tag_remove` **W** | Remove one target-repository change label without replacing other labels | Updated change |
| `change.feedback.comments` | Read all general change discussion comments | IDs, authors, bodies, URLs and creation/update times |
| `change.feedback.reviews` | Read all published review submissions, including review bodies | IDs, authors, state, body, URL, submitted time and reviewed revision |
| `change.feedback.threads` | Read inline review threads with complete pagination | Thread IDs, resolved/outdated state and code locations |
| `change.feedback.thread_comments` | Read every comment in one thread with complete pagination | Comment IDs, authors, bodies, URLs, update times, replies and revisions |
| `change.ready` **W** | Move a draft to ready for review | Updated change |
| `change.ready_for_review` **W** | Guarded Publisher write: mark one exact draft change ready for review at `expected_head_sha`; re-read first and refuse a moved head, closed or merged change; an already-ready change is a no-op | Receipt: change URL, head SHA, state, draft flag, `ready`/`unchanged`/`blocked` and reason; caller reads back |
| `change.review` **W** | Submit a review (`approve`, `request_changes`, `comment`) at an exact head under the bound reviewer identity | Review id |
| `change.merge` **W** | Merge an open change at an exact head with a recorded approval reference | Merge commit |
| `change.link_item` **W** | Add the change to its source work item through the configured native association, preserving existing links | Association identity/result; caller must read back |

Feedback reads must distinguish a complete empty result from permission errors,
missing fields or incomplete pagination. A change's discussion, review bodies and
inline threads are separate surfaces. A comment on an outdated location may still
require work. Read comments for every thread; do not truncate nested replies.
Scope change labels and feedback to the target repository even when the original
work item lives in a different tracker repository.

Development applies [issue–PR linkage](issue-pr-linkage.md): source URLs are always
required in the accepted PR description block; each native association must be
verified separately. A null/implicit `change.link_item` is not proof of absent
capability. Inspect supported provider schema/integrations when unresolved; do not
invent commands. Discovery/access gaps stay partial, while only confirmed native
absence allows the additional issue-side PR list. This contract does not claim
Jira/monday adapters are implemented.

### Branches

| Action | Does | Returns |
|--------|------|---------|
| `branch.list` | Read remote branches matching the request identity | Branch names and revisions |
| `branch.push` **W** | Publish the configured branch without force | Remote branch and revision |
| `branch.create_for_item` **W** | Create a work branch tied to an item, from a base | Branch name |

### Evidence

| Action | Does | Returns |
|--------|------|---------|
| `evidence.upload` **W** | Upload a local capture as an attachment for the target change description | Attachment URL and local-file mapping, or explicit failure |
| `evidence.get` | Verify an uploaded attachment; optional `mode: attachment` checks the direct URL or compose preview before embedding, default `mode: embedded` checks the saved reviewer-facing description | Attachment URL, mode and observed loading result, or explicit failure |

Verify the same returned upload URL before substituting it into prepared text.
A caller using dependent publication operations needs `attachment` mode and a
later `embedded` check after saving the description. Pre-save loading does not
prove the saved description contains the image. If a provider cannot verify an
upload before embedding, report that sequencing capability gap; do not claim an
unverified output is ready. Both modes are reads under the same action. Publication read records use `url`
for the attachment URL; bind it to the deployment's attachment URL parameter
and resolve the change page from the declared target identity.

Design evidence is uploaded separately from branch publication. The deployment
binds the provider's supported attachment UI or documented upload API; a browser
operation is a valid binding and must name its required runtime capability.
Do not invent a CLI upload endpoint. Verify the returned URLs and rendered images;
an existing PR, local image path or repository content URL does not prove upload.
Keep the local-file/source-revision/attachment mapping in the project run record.
An unavailable upload capability blocks evidence publication, never authorizes
committing media as a fallback.

### Board and taxonomy

| Action | Does | Returns |
|--------|------|---------|
| `board.list_items` | Items on a board view | Items |
| `board.list_fields` | Field definitions and their options | Fields |
| `taxonomy.list_labels` | Read labels available in the configured repository | Labels |
| `taxonomy.ensure_labels` **W** | Create missing labels, report forbidden ones | Report |
| `taxonomy.ensure_milestones` **W** | Create missing milestones or iterations | Report |

### Releases and environment

| Action | Does | Returns |
|--------|------|---------|
| `release.list` | Releases or versions | Releases |
| `release.get` | One release and its contents | Release |
| `release.create` **W** | Create a release for an exact version tag, as a pre-release or a full release | Release id, url |
| `env.check_auth` | Confirm the provider is reachable and authorised | Status |

## Binding an action

The deployment maps each action to a command template. Placeholders resolve from
the deployment itself, so a skill never carries a repository, a board id, or a
provider's flag syntax:

```yaml
provider_actions:
  item.get: "gh issue view {item} --repo {tracker.repository} --json number,title,body,labels,state"
  comment.list: "gh issue view {item} --repo {tracker.repository} --json comments"
```

Write-action templates (**W**) are recorded only in Publisher's target binding,
which `publisher-target-setup` maintains and the learning flow extends; no other
file carries a provider write command.

An action a deployment does not bind is **unavailable**, and a skill needing it
stops with that fact rather than improvising a command. Unavailable is a
legitimate answer: not every tracker has every concept.

## The rule for skills

A skill names the action and its inputs. It does **not** name any provider's
CLI, API request, tool or flags — not in a step, not in a fenced example, not in
a checklist. A concrete command appears in exactly one place: the deployment,
which Publisher's target binding reads.

A skill outside Publisher and Instance CRUD may perform read actions only. For a
**W** action it composes the content, freezes its authority and sends one write
request to Publisher; it then reads back Publisher's receipt. A missing Publisher
path or binding is a `blocked` result that starts the Publisher learning flow,
never permission to write another way.

Provider setup (labels, fields, options, milestones, views) is also a write: a
provider-configurator decides *what* to set up and hands the writes to Publisher.
It keeps no write commands of its own.

## Shared publication consumer

The internal Publisher is the only consumer of the **W** actions; it receives
them through a caller-frozen publication package.
It does not introduce a second provider adapter or one skill per operation.
The caller resolves account, deployment, target/tracker routing, exact content
and permitted transitions; Publisher verifies guards, executes bound actions and
records remote outcomes. Missing bindings remain gaps, not permission to invent
commands. Workflow-specific readiness and queue policy remain with the caller.

### Directed delivery dependencies

For promotion and Dev readiness, the selected binding must support `item.link` with
neutral relation `blocks` (prerequisite → dependent) and a complete dependency
projection through `item.get`. Readback identifies actual endpoints/direction and
incoming blockers, with pagination/completeness and access outcomes distinguished.
Resolve required transitive prerequisites and inspect linked implementation/merge
records against the configured base. Parent-child links or prose cannot substitute.
A provider lacking this capability returns an explicit unsupported gap; do not claim
successful handoff or readiness. Provider syntax and repository choices stay in the consumer workspace.
