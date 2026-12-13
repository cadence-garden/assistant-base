# Agents library

Portable role definitions for the Product Lifecycle Organization (PLO). Each file describes **what an agent role does** — behavior, responsibilities, and handoffs — without project-specific product decisions or GitHub bindings.

## What makes a role core

A role belongs here only if its responsibilities survive the **strip test** and pass
the four **admission tests** — a role that only makes sense for one product is an
*instance* of an existing abstract, configured, not a new abstract.
[core-definition.md](../docs/process/core-definition.md)

## Layout

```
agents-library/
├── library.schema.yaml          # Role index (id, domain, abstract path)
├── docs/
│   ├── agent-conduct.md             # Shared behavior for every role
│   ├── role-configuration-pattern.md
│   └── templates/role-config.template.yaml
└── {domain}/{role-id}.md        # Abstract role definition
```

## Inheritance

Project agents **inherit** from library roles via:

1. [`.cadence/roles/library.yaml`](../.cadence/roles/library.yaml) — pointer to this library root
2. [`.cadence/roles/{id}/config.yaml`](../.cadence/roles) — project product context (wins on decisions)
3. [`docs/instances/agents/{id}/`](../docs/instances/templates/agent-index.template.md) — manifest, context, skills

**Shared baseline:** every role and delegate loads [agent conduct](docs/agent-conduct.md)
through the always-apply rule; role-specific behavior does not duplicate it.

**Load order:** project config and manifest first; library abstract loaded for the acting role; additional library roles loaded lazily on delegation.

See [role-configuration-pattern.md](docs/role-configuration-pattern.md) for the three-layer model and skill invocation contract.

Process roles (QA, Designer, stakeholders and others) are not defined here: they belong to
the process packages that own them.

## Adding a role

1. Add abstract `{domain}/{role-id}.md` here
2. Register in `library.schema.yaml`
3. Add roster entry in `.cadence/roster.yaml`
4. Create instance docs under `docs/instances/agents/{id}/`
5. Optionally add `.cadence/roles/{id}/config.yaml` when the role is enabled in this project

Do **not** duplicate abstract `.md` files under `.cadence/roles/`.
