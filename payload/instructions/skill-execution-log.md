---
description: Emit an Execution log when a skill or flow finishes; full call tree only when someone would read it
alwaysApply: true
---

# Skill execution log

When a **skill or flow finishes** (completed, stopped early, or failed), append an
**Execution log** to the chat reply. Required for L1, L2, and L3 runs, including
delegation subtrees.

**Format spec — read it before emitting a full log:**
[docs/process/skill-execution-log.md](../docs/process/skill-execution-log.md).
It carries the call-tree notation, the `run`/`call` verbs, the
`context` / `payload` / `out` patterns, the Agents-load footer, tally rules, and
worked examples. This rule does not restate them.

## When to emit

- **Always** at the end of the user-visible response.
- Emit on **stopped** and **failed** runs too.
- Skip only if the user explicitly asks for no log.

## Verbosity

The full call tree is diagnostic output. Emit it when someone would actually read
it; otherwise emit the compact form. Default per the deployment's
`execution_log.verbosity` (`auto` when unset).

| Form | When |
|------|------|
| **Full** — header, call tree, footer, agents load | Outcome is **stopped** or **failed** · more than one agent was called · a delegation or parallel fan-out ran · any step reported a downgrade, skip, or refusal · the user asked for it |
| **Compact** — header + `Artifacts:` + `Next:`, no tree | A clean single-agent run whose effects are already visible in the reply |

Compact form:

```markdown
**Run:** `{skill-id}` · {scope} · ✅ completed · {N} steps
**Artifacts:** … · **Next:** …
```

Full-form header:

```markdown
## Execution log

**Entry:** `{skill-id}` · **Scope:** {scope} · **Outcome:** {✅ completed|⏹ stopped|❌ failed}
```

`verbosity: full` in the deployment forces the tree on every run; `auto` applies
the table. Compact never hides a problem — any anomaly promotes the run to full.

## Do not

- Emit a tree without a parent `👤 call` for each agent (except an L3-only entry).
- Omit `📎 context:` under any `call`.
- Use a heading other than `## Execution log` for the full form.
- Pad a compact log back into a tree because the run "felt significant" — the
  table decides, not the feeling.
