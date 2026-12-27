'use strict';
// Which files of a package protect, and which only instruct. A damaged instruction text, role or task stops
// whoever needs it. A missing protection stops everything; a changed one stops whoever loads it, and `verify()` marks
// both, so that a caller who goes on in spite of a problem can look there. Whatever is not surely a text counts as a protection:
// programs, schemas, settings and file kinds that nobody has thought of yet.
const TEXT = /(?:\.md|(?:^|[/.])context-map\.json)$/i;
// Texts that say who may write outside the project, and how: roles, tasks and Patterns.
const WRITING = /(?:^|\/)(?:publisher|instance-crud|crud)(?:\/|\.)|(?:^|\/)(?:13-write-through-the-publisher|17-declared-authority)\.md$/i;
const isProtection = path => !TEXT.test(path) || WRITING.test(path);
// The package that a person can install: an owner may be a folder inside it, such as `@cadence-garden/name/folder`.
const installable = owner => owner.split('/').slice(0, owner.startsWith('@') ? 2 : 1).join('/');
module.exports = {isProtection, installable};
