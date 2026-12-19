# Role references: learning

Loaded on `reference.learn`: proposing shelf entries from project sources or a
shared link. Part of [role references](role-references.md).

Shelves fill themselves from what the project already says. An entry is **confirmed**
when its `source` is the project's own material, which only its members can write, and the
location opens and matches the description; otherwise it stays **proposed**. No person is asked for it.

| Where | Who | What becomes an entry |
|-------|-----|-------------------------------|
| Project documentation and repository READMEs, `docs/`, contributing guides | The Gardener while learning the project; Dev while building its repository map | Links and files that describe a tool or source a role would consult: component library, design files, API specifications, dashboards, runbooks, release notes |
| Tool configuration in a repository | Dev while building its repository map | A Storybook, OpenAPI or similar configuration, as the reference it produces |
| A link the user shares in a conversation, or one in an issue thread | The assistant in that conversation or run | That link, as proposed, with a suggested `use_when` |

Documentation and repository sources are written without asking; they are already
the project's own material. A link from a
conversation or an issue thread is saved as `proposed` and reported, because anybody may
have written it. It becomes `confirmed` when the project's own material names it or the
user says to keep it; when the user declines it, `rejected`. A link from a private
conversation is not saved unless the user asks for it. A "private conversation" is any
direct message or channel the project does not already list as a documentation source.

Assign each to the role that would consult it, or to the shared shelf when several
would. Record the `source`, a `use_when` drawn from what the source says the
reference is for, and keep duplicates out by matching `location`. Never store a
credential, token or a link that carries one. A `rejected` entry is kept so it is not proposed
again.

