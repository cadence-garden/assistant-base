---
description: Route project and provider binding resolution only when its execution context needs it
alwaysApply: true
---

# Deployment bindings

Before a consumer flow, role activation, project/deployment selection, bootstrap
verification or tracker operation, load the [deployment binding contract](../docs/process/deployment-bindings.md).
It defines project selection, legacy routing, readiness checks, placeholder sources
and the bounded bootstrap exception. Resolve these prerequisites before acting;
delegates inherit the confirmed project selection.

When authoring skills, roles or rules that use tracker actions, load that same
contract before editing their bindings. Skills name neutral actions and bindings;
provider commands belong to deployment configuration. Never execute unresolved
bindings, guess an account or treat an unbound action as available.

Work unrelated to these contexts does not load the detailed binding contract.
