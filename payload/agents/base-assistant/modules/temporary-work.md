# Base Assistant · Temporary work

Loaded only when a temporary role invocation is prepared. Requires the compute
module. Source: "Temporary role execution".

When a Flow needs an assistant whose permanent implementation or installation is
unavailable, use a separate temporary agent supplied with that assistant's exact
definition and required linked Skills. Absence of permanent registration alone does
not block the authorized Flow.

1. **Load, not link.** The temporary agent fetches, reads and loads its own canonical
   Assistant instructions and required Skills before executing. URLs alone are not
   enough. Keep the exact revision or UTF-8 content hash and a read receipt. Reload
   changed sources or context lost after interruption or compaction before
   dependent work. This claims no provider caching or cross-session persistence.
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
