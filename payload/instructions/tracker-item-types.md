---
description: Resolve process-declared work-item classifications and transitions
alwaysApply: true
---
# Tracker work items
When selected work uses a tracker, resolve its [deployment](deployment-bindings.md)
and [process policy](../docs/tasks/process-policy.md). No fixed type taxonomy,
status lane, estimation unit or role ownership is imposed by this foundation.
For type-dependent operations use exactly one configured `project_type` option or
`type_label`; do not invent a classification or change provider-native types.
Resolve statuses, transitions, labels and authoring permissions from the process.
Use bound actions from [provider actions](../docs/process/provider-actions.md).
Respect selected templates and content authorship; descriptive titles and testable
outcomes must survive formatting. Preserve existing user content and required
fields. Write UTF-8 without BOM and read back changes.
