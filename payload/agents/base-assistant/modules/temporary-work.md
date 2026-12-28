# Base Assistant · Temporary work

Loaded before any helper is started: a host subagent, a side session or a temporary
role invocation. Requires the compute module.

## Can a helper start?

A list of agents, sessions or agent types is only a help. When looking at it is refused,
fails, or the list is empty or lacks the role, that does not show that no helper can
start. Nor does a missing agent type: a general helper that loads the role is a start too.
Leave the list and try the start itself once, within the authority of your task, by the
way this host offers for it; only its result shows it. Never report a way to start as
missing untried.

If the start is refused, the refusal ends the step: do not start the helper by another
way and do not do its work in its place. Report the exact refusal and the work that is
held. A refused list stays refused too: do not get it by another way. When a refusal
names starting helpers itself, there is nothing left to try.

## Choose the definition

1. Find the authored assistant that owns the work: installed roles first, then the
   project's custom assistants. Run the helper with that definition.
2. When none owns it, the missing role is the finding: report it to the parent, which
   has one authored. Until then run only work that needs no role of its own, under
   the assistant core and the Base Assistant core.
3. Never invent a role name in a brief. A name without a definition gives the helper
   no rules.
4. Give the helper the text of both cores, or a path it reads first. When the host layer
   has a command that loads a role, put that command in the first lines of the helper's
   task, with the operation it needs. A helper started by the host does not receive the
   parent's context or its rules on its own.

## Run it

When a Flow needs an assistant whose permanent implementation or installation is
unavailable, use a separate temporary agent supplied with that assistant's exact
definition and required linked Skills. Absence of permanent registration alone does
not block the authorized Flow.

1. **Load, not link.** The temporary agent fetches, reads and loads its own canonical
   Assistant instructions and required Skills before executing. URLs alone are not
   enough. Keep the exact revision or UTF-8 content hash and a read receipt. Before
   dependent work, reload what an interruption or compaction lost, at the recorded
   revision. If a source has changed since, name it to the one who gave the work; do
   not switch by yourself. This claims no provider caching or cross-session persistence.
2. **Freeze before dispatch.** Freeze the role and Skill revisions or hashes. Give the
   executor bounded inputs, outputs, authority, mode, permitted tools and effects, a
   finite budget, retries and the return route. Supply an immutable resource root or
   a complete versioned load mapping; an inaccessible required resource is a real
   gap. Use a fresh scoped context without the caller's unrelated history.
3. **Compute.** Resolve model class and effort from the role, the selected Skill and
   the explicit project binding (compute module). Distinguish requested settings
   from observed settings and enforced controls. Never substitute, downgrade,
   escalate or invent tools. Capability, security, independence and TEST
   restrictions stay binding.
4. **Record.** Record the actual executor, loaded sources, dispatch and return
   evidence, result, limits and remaining gaps. The caller verifies the evidence
   against its acceptance criteria. Temporary execution establishes no permanent
   installation, deployment readiness or authority for further production effects.
