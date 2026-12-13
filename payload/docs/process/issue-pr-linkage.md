# Issue–PR linkage

Development uses [provider actions](provider-actions.md) and the selected project's
accepted PR template. Source issues and PRs may live in different providers or
repositories. This contract describes discovery and readback requirements; the
reference cases below do not install or claim an implemented adapter.

## Required result for every PR

Every PR description **always** contains the full source issue link in the project's
accepted **Resolves/Closes** block. Resolve the exact issue-type-to-keyword formatting
from its template/configuration; do not invent a global mapping. Keep this reference
when a native association exists. Preserve the project's issue closure policy and
provider semantics; do not add closing syntax merely as a neutral-link workaround.

Associate **each** PR with the source issue using the provider's supported native
mechanism when available. This includes 2–4 authorized release PRs, cross-repository
changes and a later follow-up fix after an earlier PR merged. Enumerate and preserve
existing associations across open, merged and closed history. A new link is additive;
one successful association does not prove the whole set. Targets come from approved
scope/comments/config, not inferred release branches. Checkout creation and lifecycle
remain developer-managed under existing deployment bindings.

## Discovery and execution

1. Read the known project binding and existing associations, including pagination.
   Resolve the tracker and change-provider target identities separately.
2. Prefer the configured supported `change.link_item` binding, or its documented
   implicit association mechanism, requested from Publisher as a write request (the
   caller never writes the association itself). A null command is an
   unresolved/implicit binding, **not proof that the provider lacks the capability**:
   Publisher returns it as a learning gap. `item.link` means work-item
   relationships; it does not by itself prove native PR association.
3. If the expected field/binding is not found, actually inspect accessible provider
   fields/schema, development-tool integrations and association metadata using
   supported reads/UI. A missing familiar field name is insufficient. A configured
   unavailable action is not permission to invent an API command or write operation.
   Resolve supported existing mechanisms; an unimplemented adapter remains a gap.
4. Record the discovered mechanism, actual identifiers, permissions and how its
   saved result can be read, and hand them to Publisher's learning flow. Publisher
   adds the specific PR while preserving prior links.
5. Re-read the provider's association result for **every** PR/source-issue pair and
   target base. Also re-read each PR description's source issue reference. A write
   response, issue mention or generic related-item link is not native-link proof.
6. Only after confirmed absence of a native association capability, additionally
   maintain an issue-side list of **all** implementation PR URLs with repository and
   target release or base, preserving older attempts. Publisher adds or updates it
   idempotently from the caller's write request; the caller reads back the complete list. The mandatory source link in every PR still remains.
7. Failed access, missing integration permissions, unreadable/unwritable fields or
   unavailable discovery are **partial linkage**, with exact reason and next action;
   do not report success or use “capability absent” fallback without that evidence.

A run records each pair as native-linked-and-read-back, confirmed-absence-fallback-
and-read-back, or partial with its concrete gap. This result does not change issue
closure, PR readiness or merge authority.

## Provider reference cases (conditional)

| Provider case | Discover and verify |
|---------------|---------------------|
| GitHub issues and PRs | The Development sidebar supports manual issue associations, including a PR in another repository. Branch association can feed it. Read the actual association; a plain URL or a generic `item.link` written by Publisher is not proof. Closing-keyword native linkage is limited to PRs targeting the default branch, and merge can close linked issues. Preserve the accepted closure policy and explicitly verify release PR associations. [GitHub documentation](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue) |
| Jira with GitHub integration | Discover the installed development-tool integration and actual issue key format. Branch/commit/PR-title keys can populate the Development panel; View Development Tools permission is required. Do not model this as an arbitrary custom field or infer absence from an invisible panel. [Atlassian documentation](https://support.atlassian.com/jira-cloud-administration/docs/use-the-github-for-jira-app/) |
| monday dev with GitHub integration | Discover the specific integration and Item ID column. Item ID in the PR title/name or description can connect the PR to the item. This is a monday dev integration capability, not a universal field in every monday project/plan. [monday documentation](https://support.monday.com/hc/en-us/articles/21561098689298-GitHub-integration-connecting-items-to-pull-requests) |

These are cases to investigate, not universal provider implementations. Configure
only verified available mechanisms and their readback; missing support stays explicit.
