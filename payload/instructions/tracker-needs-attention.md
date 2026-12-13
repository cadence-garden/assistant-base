---
description: Apply the selected process human-review gate when tracker work uses it
alwaysApply: true
---
# Human review gate
An attention gate is optional process policy. Resolve its label or field, triggering
operations, admission exclusions and authorized removal conditions from the selected
[process policy](../docs/tasks/process-policy.md) and deployment.
If a selected capability requires a gate and that binding is missing, stop its
dependent mutation and report the gap. Do not fabricate a label or create one merely
because an example names it. Explicit authorization and readback are required for
provider writes, and every such write is a request to Publisher, which alone
writes the label or field. A gate raised by an admitted invocation follows that invocation's
declared ordering; it does not retroactively invalidate its already checked entry.
