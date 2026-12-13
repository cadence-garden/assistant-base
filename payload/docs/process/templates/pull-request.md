# Pull Request — default publication layout

Use [template resolution](../publication-templates.md). Replace placeholders with
verified facts; omit optional sections without padding. Project templates take
priority. Do not repeat the artifact title in its body.

```markdown
## Summary

[What changed and why, in one or two sentences. State material scope limitations.]

Type: [Applicable release/change classification]

## Changes

- [Each material change, grouped by area; omit mechanical detail the diff already shows.]

## Test plan

- [Check actually performed and result]
- [Material checks not performed and reason, when applicable]

## Screenshots

[A `{{media:<id>}}` marker for each visual change, at the spot it illustrates. Omit this section when nothing visible changed.]

## Linked item

[Project-configured issue association or closure keyword]: [Source task link]

Parent Story: [Link, when applicable; do not claim it is resolved by a partial task]

RELNOTES= [User-facing effect, or an explicit statement of no release effect]
```
