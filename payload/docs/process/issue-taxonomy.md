# Process-declared work-item taxonomy
The [tracker schema](../../schemas/tracker.schema.yaml) defines binding mechanics;
the selected [process policy](../tasks/process-policy.md) defines meanings.
Assistant Base requires no Spike/Epic/Story/Task/Bug taxonomy and no iteration lifecycle.
A type classifies work, a status records lifecycle position and a label adds context
or a gate. These remain distinct from activity names and provider open/closed state.
Map declared logical types to existing provider field options or type labels. Use
one representation per classification and allow its configured prefixes. Preserve
unrelated provider values. Never create a type or label from an example alone.
For setup, inspect complete scoped metadata, propose missing/conflicting bindings,
apply authorized additions and read back exact values. Type-sensitive operations
require only the types they use; tracker-free work needs no taxonomy. Content
ownership, completion criteria, estimates and gate rules come from process policy.
Where an issue-type field is bound, the [Cadence issue standard](standards/issue-standard.md#issue-type)
requires an explicit, read-back value on every added issue.
