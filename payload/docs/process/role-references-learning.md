# Role references: learning

Loaded on `reference.learn`: proposing shelf entries from project sources or a
shared link. Part of [role references](role-references.md).

Shelves fill themselves from what the project already says. An entry is **confirmed**
when its `source` is the project's own material, the location opens and the content
matches the description; otherwise it stays **proposed**. No person is asked for it.

| Where | Who | What becomes an entry |
|-------|-----|-------------------------------|
| Project documentation and repository READMEs, `docs/`, contributing guides | The Gardener while learning the project; Dev while building its repository map | Links and files that describe a tool or source a role would consult: component library, design files, API specifications, dashboards, runbooks, release notes |
| Tool configuration in a repository | Dev while building its repository map | A Storybook, OpenAPI or similar configuration, as the reference it produces |
| A link the user shares in a conversation, or one in an issue thread | The assistant in that conversation or run | That link, offered once with a suggested `use_when` |

Documentation and repository sources are written without asking; they are already
the project's own material. A link from a conversation or an
issue thread is offered once instead: a yes saves it as `confirmed`, because the user
has just vouched for it; a no saves nothing for a private conversation and `rejected`
otherwise. A "private conversation" is any direct message or channel the project
does not already list as a documentation source; a declined private link is not
stored, so it may be offered again in a later run.

Assign each to the role that would consult it, or to the shared shelf when several
would. Record the `source`, a `use_when` drawn from what the source says the
reference is for, and keep duplicates out by matching `location`. Never store a
credential, token or a link that carries one; a link from a private conversation is
saved only after the user says yes. A `rejected` entry is kept so it is not proposed
again.

