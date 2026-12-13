# Publisher write trail

Reference for [publication-execute](../SKILL.md). Every verified
publication that Publisher performs is appended to the write
trail, so a garden can prove that a write went through Publisher. A provider object without a matching
trail entry was not written through Publisher.

## Location

`.cadence/publisher/write-trail.jsonl` in the garden, next to the bindings, unless the target binding's
`publisher.write_trail` names another garden path. The folder is protected: package updates and
migrations never overwrite it. Append only; never rewrite or delete an entry. Entries hold references
and digests only, never content or credentials.

## Entry

One JSON object per line, written after the operation's verification read succeeded:

| Field | Meaning |
| --- | --- |
| `at` | ISO time of the verified read-back |
| `request_id` | The card's request ID (stable across retries) |
| `package_id`, `operation_id` | The execution package and its operation (tracker targets), else `null` |
| `caller` | `{role, assignment_id, authorization_ref}` of the requesting Assistant |
| `intent` | The request's intent action, for example `create`, `comment`, `send`, `upload` |
| `action` | The package action for tracker targets (for example `item.create`), else the binding operation |
| `binding` | `{id, interface, status}` of the binding used (`cli`, `api`, `mcp` or `browser`) |
| `media` | The placed media ids in placement order |
| `executor` | The Instance CRUD Skill or `publisher` for actions executed in Publisher |
| `target` | `{kind, destination, id}` from the binding; for board actions also the board |
| `remote_id`, `url` | The verified provider identity |
| `readback_sha256` | SHA-256 of the canonical verification read the write was accepted on |
| `learned_from` | `requester`, `gardener`, `user` or `migration` when this write first verified the binding, else `null` |
| `egress_receipt` | The `receipt` of the clear [egress leak check](../SKILL.md#egress-leak-check-mandatory) the publication passed (`sha256:` over the canonical request and the private-terms list digest) |

`unchanged` and `already-matching` results are logged with `remote_id` and no new write. Failed or
uncertain operations are not trail entries; they stay in the result.

## Blocked entries

A publication the egress leak check stops is also a trail entry, appended by the check itself
(`--trail`) before anything is written:

| Field | Meaning |
| --- | --- |
| `at` | ISO time of the check |
| `request_id`, `caller.role`, `intent` | From the request; `[withheld]` when that value itself holds a private term |
| `outcome` | `blocked` |
| `reason` | `private_term_blocked`, `terms_list_invalid`, `content_unreadable`, `request_invalid` or `check_failed` |
| `term_ids` | The ids of the matching private terms, never the terms or the matched text |
| `signal` | `{level: red, to: coordinator, reason}`: the red signal raised to the coordinator |

A blocked entry carries no remote identity: nothing left the workspace.
