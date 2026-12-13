# Project agents

Package context is the operational default. Existing applicable consumer additions
load last; absent optional config, instance indexes and native adapters are normal.
Create only actual requested customization or confirmed bindings, never an empty
local mirror on first entry. Native `@`/slash discovery is an explicit host opt-in;
role and task execution still follows documented gates and verified capabilities.


This directory holds project agent configuration and neutral examples. Parent
roles have `{agent-id}/config.yaml`; owned delegates may be nested under their
parent. Shared internal roles, such as Publisher, have a separate configuration
referenced by each permitted caller. A directory does not make a role user-facing.

## Layout

```
.cadence/roles/
├── library.yaml
├── references.yaml           # shared references shelf (optional)
└── {agent-id}/
    ├── config.yaml           # @{agent-id}
    └── delegation/{delegate-id}/config.yaml
```

**Invoke delegation modes via the parent `@` agent**, not as separate `@` mentions.

Assistant Base ships no process roles: Base Assistant and Author
only. Process roles and their configuration examples come from the packages that
own them, for example QA and Product Owner from `@cadence-garden/scrum-core`
and Publisher from `@cadence-garden/assistant-base/toolshed`.

**Not here:** abstract role `.md` files, domain subfolders, roster, deployments, or validation scripts.

Full roster: [`.cadence/roster.yaml`](../roster.example.yaml). Instance index: [`docs/instances/agents/index.md`](../../docs/instances/templates/agent-index.template.md).
