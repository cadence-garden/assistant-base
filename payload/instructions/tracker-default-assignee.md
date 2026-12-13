---
description: Resolve the confirmed default assignee for selected tracker operations
alwaysApply: true
---
# Tracker default assignee
Use the assignment policy declared by the selected process and confirmed project
configuration. Resolve an intended current-user assignment through `env.check_auth`
when needed; the authenticated login is not automatically the intended assignee.
Preserve existing assignees unless the operation explicitly authorizes changing them.
An unresolved required assignment blocks only the dependent operation.
