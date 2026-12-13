# Role references: standard library items

Loaded on `reference.library`: producing or maintaining a role's standard items.
Part of [role references](role-references.md).

Plant defines the kinds of items a role keeps and their templates; only the role
configured in the project can produce them, from the project's own sources. Without
a project they are definitions, not artifacts.

| Role | Item | Kind and template | Use when |
|------|------|-------------------|----------|
| Senior Dev | Architecture map | Repository knowledge [index](../instances/templates/repository-knowledge/index.template.md) | Every repository-reasoning task starts here |
| Senior Dev | Domain maps | Repository knowledge [areas](../instances/templates/repository-knowledge/area.template.md): responsibility, feature structure and nesting, placement and dependencies | The task touches that domain |
| Senior Dev | Improvement maps | Repository knowledge [proposals](../instances/templates/repository-knowledge/proposal.template.md): up to three alternative structures, or small advice | Only on an explicit technical-improvement request, per the improvement case |

Maps are maintained as the role learns, under the repository knowledge contract;
a shelf entry points to them rather than copying them.
