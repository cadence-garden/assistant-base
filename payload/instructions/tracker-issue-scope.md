---
description: Scope tracker issue work to the current user unless the user explicitly expands it
alwaysApply: true
---

# Tracker issue scope

Repo: **`{tracker.repository}`** from the active deployment ([deployment-bindings](deployment-bindings.md)). Resolve current user: `env.check_auth`.

## Default scope — assigned to me only

- **List, read, comment, transition status, link, or plan work** only on issues where the current user is an assignee.
- When listing or searching issues, filter by assignee:

```text
item.list
item.get
```

- If an issue is **not** assigned to the current user, treat it as **out of scope** unless the user explicitly includes it in the request.

## Create — always assign to me

- Every new issue **must** carry the deployment's default assignee in the `item.create` write request the caller sends to Publisher.
- Do not create unassigned issues unless the user explicitly asks for no assignee or a different assignee.

## Interact with other issues — explicit only

- Reading, commenting, editing, closing, labeling, or linking **unassigned or other-assignee** issues is allowed **only** when the user **explicitly** names that issue (number/URL) or clearly says to work on issues beyond their own (e.g. "also update issue #{item}").

## Edit or delete — confirmation required

- **Editing** (title, body, labels, status, assignees, milestone) or **deleting/closing** an issue **not** assigned to the current user requires **explicit user confirmation** before sending the write request to Publisher — even when the user mentioned that issue for read/comment purposes.
- Prefer comment-only updates on others' issues unless the user confirms field edits.

## Examples

| Request | Allowed? |
|---------|------------|
| "Create a spike for X" | Yes — send an `item.create` request to Publisher with the current user as assignee |
| "What's on my backlog?" | Yes — items assigned to the current user only |
| "Comment on #{item}" (not assigned to me) | Yes — comment only if user named #{item} |
| "Set #{item} to in-dev" (not assigned to me) | **Ask for confirmation first** |
| "Close all open spikes" | No — too broad; list **my** spikes or ask user to name issues |
