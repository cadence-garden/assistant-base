---
description: Keep durable project data outside replaceable dependencies and caches
alwaysApply: true
---

# Project-owned storage

Store project configuration, agent additions and durable work results in the
consumer's chosen persistent locations. Installed dependencies, package caches,
virtual environments and downloaded/generated resource bundles are replaceable
inputs, never the home of unique project data. This applies regardless of package
manager or directory name. Temporary reproducible scratch data may use a designated
cache; required evidence and unique authored work need a durable destination.

For generators, resolve resource input and consumer output roots separately.
Read templates from the dependency; write project files only to the explicit
consumer root. Validate resolved paths and symlinks before writing. If a tool
cannot separate those roots, repair it or use a verified consumer-side procedure;
do not run it inside an installed dependency and hope to move the result later.

Dependency installation/build/update may manage its own replaceable files; that
permission does not extend to storing project material there. Editing the actual
source checkout of a dependency is separate, explicitly scoped development work.
Preserve existing misplaced data before any authorized migration or reinstall;
never delete or overwrite it just to enforce this rule. Follow the consumer's
version-control policy rather than copying a reusable source checkout's ignores.
