# Publication contract

Read this contract before any assistant prepares something for publication, and
before Publisher learns, stores or uses a write path.

## What a publication is

> **A publication is any action that creates, changes, sends or removes content
> outside the assistant's own workspace, through any interface (CLI, API, MCP,
> browser).**

Publisher is the only assistant that performs publications. Every other
assistant, including the Gardener, prepares a publication request and sends it to
Publisher. The scope comes from that property alone, never from a list of
services: a tracker comment, a document, an email draft or a social post are
illustrations, not a closed set.

What stays free for every role:

- **Reading** anything it is allowed to read, through any interface.
- **Local work** inside its own workspace: the garden's files and git commits in
  the working copy.

The boundary is the moment content leaves the workspace: a push, a post, a send,
an upload. A push of commits to a remote is a publication.

## Who owns what

| Requester (any assistant) | Publisher |
|---|---|
| *What* is published and *in what shape*: content, media, format rules, placement markers | *How* to write to the target: method, upload, rendering for the target, readback |
| The target, or the intent when the target is not known | The binding that resolves a target or intent |
| The authority for this publication | Following the rules exactly; never guessing |

## The publication request

The requester prepares one request ([schema](../../schemas/publication-request.schema.json)):

- **Content:** the text, with any media placed by markers. Media can be any file:
  images, screenshots, video, attachments.
- **Format rules:** the template or format contract for this kind of item (for
  example the story, Bug or PR-description template), with its required
  sections, labels and fields. `format` names exactly one source:
  `template_ref` (a template resolved by
  [publication templates](publication-templates.md)), `inline` (the format rules
  as text, when no template applies, usually with `required_sections`) or
  `template_payload` (a template file sent with the request, relative to the
  request file, with its `template_sha256`). `required_sections`,
  `required_fields` and `allowed_labels` apply to any of the three.
- **Placement markers:** wherever a medium belongs, the author writes
  `{{media:<id>}}` at that exact spot. Each marker is bound to exactly one
  attached file, and each attached file to exactly one marker.
- **Target or intent:** a known binding id, or a plain description of the
  destination when no binding is known yet.
- **Authority:** the reference that authorizes this publication.

`scripts/validate-publication-contract.py request <file>` checks a request offline. It first
validates the request against its [schema](../../schemas/publication-request.schema.json)
with a small standard-library checker (the keywords the schemas use: `type`,
`required`, `properties`, `additionalProperties`, `propertyNames`,
`minProperties`, `enum`, `const`, `items`, `minItems`, `oneOf`, `anyOf`, `allOf`,
local `$ref`, `pattern`, `minLength`; a schema using any other keyword is refused
as `schema_unsupported`). Each schema violation is `malformed` with its path, for
example `schema: request.requester.run_id is required`. It then returns a precise
error to the requester, and Publisher does not guess, when:

| Code | Meaning |
|---|---|
| `malformed` | The request breaks its schema, or `format` does not name exactly one of `template_ref`, `inline`, `template_payload` |
| `template_hash_mismatch` | A `template_payload` file differs from its `template_sha256` |
| `marker_without_media` | A `{{media:<id>}}` marker names no attached file |
| `media_without_marker` | An attached file has no marker in the content |
| `duplicate_marker` | A marker appears more than once |
| `media_hash_mismatch` / `content_hash_mismatch` | A file differs from its recorded SHA-256 |
| `missing_section` / `section_order` | A required template section is absent or out of order |
| `missing_field` | A required template field has no value |
| `unknown_label` | A label is not allowed by the format rules |
| `secret_in_request` | The request carries credential-like data |

On success it returns the **placement plan**: the media in content order, each
with its marker and offset. Publisher renders the content for the target and puts
each medium where its marker sits, never collected at the end. It uploads or
attaches media the way the binding's format says the target supports. If the
target cannot carry inline media, Publisher returns `blocked` with that reason
instead of moving media elsewhere.

## Bindings: how Publisher knows a target

A binding is a generic record ([schema](../../schemas/publisher-binding.schema.json)).
The provider is data in the record, never code or prose in a role:

- **target:** what it is and where (destination reference, description);
- **method:** the interface (`cli`, `api`, `mcp`, `browser`) and the exact
  operation per key in `method.operations`, plus the read used to verify. A key
  is an intent action or a [provider action](provider-actions.md) key that
  Publisher runs. The rule is a pattern, not a list: a lowercase word, or
  `word.word_with_underscores` (for Publisher, keys like `board.add_item`);
- **format:** markup, how media are carried (inline upload, attachment, link)
  and any limits;
- **status and evidence:** `verified` with the readback that proved a write,
  `carried` when brought over from earlier working knowledge and not yet
  re-verified, or `unverified`;
- **learned from:** `requester`, `gardener`, `user` or `migration`.

A binding holds references only: no tokens, passwords, keys or cookies.
Authorization stays with the user's own tools and sessions (a signed-in CLI, a
connected MCP server). Publisher never handles credentials.
`scripts/validate-publication-contract.py binding <file>` checks the record against
its schema and rejects a record that carries credential-like data.

### Where bindings live

Verified bindings belong to the garden, in `.cadence/publisher/bindings/<id>.yaml`.
The write trail lives in `.cadence/publisher/write-trail.jsonl`. `.cadence/publisher/`
is protected the same way as `.cadence/custom/`: package updates and migrations
never overwrite it. A migration may add a binding only where none with that id
exists.

## Learning a missing path

When Publisher has no binding for a target, or a binding fails:

1. Publisher writes nothing yet and learns the method inside the same run: it reads,
   without writing, the connected tools, the service's official documentation, the
   project's knowledge and any path the requester or the project assistant supplied.
2. It asks only for what the run cannot get: missing access, which the user grants
   in their own tools (signs in, connects a server), or a reserved decision.
3. A target, account or effect that the run does not name returns to the caller for
   its own card. Publisher returns `blocked` with a **learn request** only when
   discovery ends without a method, or such access, decision or target is missing.
4. Publisher records the binding, performs the publication, reads it back and
   stores the binding as `verified` with that evidence.
5. The next publication to that target reuses the binding without asking. A new
   question comes only for missing access, a reserved decision or a target the run
   does not name; a failed
   verification turns the binding back to `unverified`.

A `carried` binding is used without asking. Its first verified write upgrades it
to `verified`.

## The execution package carries the same contract

An execution package (`scripts/validate-publication-package.py`) may carry a
`publication` section: `content_payload` (the text payload with markers), `media`
(`{id, payload}` for each attached file of any media type), `format` (a
`template_ref`, a hashed `template_payload` or an `inline` format contract, with
optional required sections, fields and allowed labels), and the `fields` and
`labels` the item gets. The package validator rejects a marker without a file, a
file without a marker, a duplicate marker and a body that breaks the format.
`place_media` renders each medium's target reference at its own marker and fails
when a marker or a medium is left over, so media are never appended at the end.

## Trackers are one adapter

For tracker targets (issues, comments, labels, boards, changes, releases) the
binding resolves to the [provider action vocabulary](provider-actions.md), and
Publisher compiles an immutable execution package that
`scripts/validate-publication-package.py` checks before any effect. Other
targets run the binding's own operation and verification read. Either way the
same request, the same placement rules and the same write trail apply.

## The write trail

Every verified publication appends one line to the write trail: time, request id,
requester, intent, binding id, interface, remote reference, readback digest and,
when the binding was learned on this request, where it came from. The trail is
the evidence that a publication went through Publisher.
