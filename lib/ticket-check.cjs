'use strict';
// Author card gate (bootstrap review): deterministic checks that the role
// core used to describe in prose.
//
// ticketCheck(ticket, ticketMarkdown): the filled card is JSON whose keys are the
// snake_case names of the rows in the Skill's packaged ticket.md table
// "Request · caller fills" (e.g. "Optional context" -> optional_context), plus
// `allowed_paths` (relative paths) and `outputs` (paths the run will write).
// A read-only card (`outputs: []`) needs no allowed paths.
// Result {ok, request_id, missing[], outside_paths[], invalid_paths[], exit};
// exit 0 ok, 1 missing or invalid field, 2 an output outside the allowed paths.
//
// Required cell: `yes`, `no`, or a condition `when <field> is <a>[, <b>] or <c>`.
// A conditional row is required while its condition holds; filled while it does
// not, the condition field is reported (a v2 `intent` without
// `template_version: v2`). The value `unknown` passes, except in a
// row whose contract says "never `unknown`" (the Intent card Objective). A
// ticket.md carrying `<!-- ticket-check: no-paths -->` is a card that writes
// nothing (Intent card, question card): it has no path gate.
//
// sizeCheck(root, contextMap): core bytes against the map budget and each module
// against the module budget (4096 bytes); not ok on any overrun.
const fs = require('node:fs');
const path = require('node:path');
const MODULE_BUDGET = 4096;
const key = name => String(name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function rows(markdown) {
  const lines = String(markdown).replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex(l => /^##\s+Request\b/.test(l));
  if (start < 0) throw Error('ticket.md has no "## Request" section');
  const result = [];
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) break;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    if (cells.length < 3 || /^-+$/.test(cells[1]) || /^required$/i.test(cells[1])) continue;
    const when = /^when\s+`?([a-z0-9_ ]+?)`?\s+is\s+(.+)$/i.exec(cells[1]);
    result.push({
      field: key(cells[0]),
      required: /^yes$/i.test(cells[1]),
      when: when ? {field: key(when[1]), values: when[2].split(/,|\bor\b/).map(v => v.replace(/`/g, '').trim().toLowerCase()).filter(Boolean)} : null,
      neverUnknown: /never\s+`?unknown`?/i.test(cells[2]),
    });
  }
  if (!result.some(r => r.required)) throw Error('ticket.md lists no required fields');
  return result;
}

const requiredFields = markdown => rows(markdown).filter(r => r.required).map(r => r.field);
const present = v => v !== undefined && v !== null && !(typeof v === 'string' && !v.trim()) && !(Array.isArray(v) && !v.length);
const relative = p => typeof p === 'string' && p.length > 0 && !path.isAbsolute(p) && !/^[a-zA-Z]:/.test(p) && !p.split(/[\\/]/).includes('..');
const norm = p => p.replace(/\\/g, '/').replace(/^\.\//, '');

function ticketCheck(ticket, ticketMarkdown) {
  const missing = new Set();
  const holds = c => c.values.includes(String(ticket?.[c.field] ?? '').trim().toLowerCase());
  for (const row of rows(ticketMarkdown)) {
    const value = ticket?.[row.field];
    if ((row.required || (row.when && holds(row.when))) && !present(value)) missing.add(row.field);
    else if (row.when && !holds(row.when) && present(value)) missing.add(row.when.field);
    if (row.neverUnknown && typeof value === 'string' && value.trim().toLowerCase() === 'unknown') missing.add(row.field);
  }
  const noPaths = /<!--\s*ticket-check:\s*no-paths\s*-->/.test(String(ticketMarkdown));
  const readOnly = noPaths || (Array.isArray(ticket?.outputs) && ticket.outputs.length === 0);
  if (!readOnly && !present(ticket?.allowed_paths)) missing.add('allowed_paths');
  const allowed = (Array.isArray(ticket?.allowed_paths) ? ticket.allowed_paths : []).filter(relative).map(norm);
  const outputs = Array.isArray(ticket?.outputs) ? ticket.outputs : [];
  const invalid_paths = [...(Array.isArray(ticket?.allowed_paths) ? ticket.allowed_paths : []), ...outputs].filter(p => !relative(p));
  const inside = o => allowed.some(a => o === a.replace(/\/$/, '') || o.startsWith(a.endsWith('/') ? a : a + '/'));
  const outside_paths = outputs.filter(relative).map(norm).filter(o => !inside(o));
  const exit = missing.size || invalid_paths.length ? 1 : outside_paths.length ? 2 : 0;
  const request_id = ticket?.request_id ?? (typeof ticket?.identity === 'string' ? ticket.identity : ticket?.identity?.request_id) ?? null;
  return {ok: exit === 0, request_id, missing: [...missing].sort(), outside_paths, invalid_paths, exit};
}

function sizeCheck(root, mapPath) {
  const map = JSON.parse(fs.readFileSync(path.join(root, mapPath), 'utf8'));
  const size = ref => fs.statSync(path.join(root, ref)).size;
  const core = (map.core || []).reduce((n, ref) => n + size(ref), 0);
  const budget = map.budget?.maxCoreBytes ?? null;
  const modules = (map.modules || []).flatMap(m => m.resources.map(ref => ({module: m.id, path: ref, bytes: size(ref), budget: map.budget?.maxModuleBytes ?? MODULE_BUDGET})));
  const over = [...(budget !== null && core > budget ? [{path: 'core', bytes: core, budget}] : []), ...modules.filter(m => m.bytes > m.budget)];
  return {ok: over.length === 0, core: {bytes: core, budget}, modules, over};
}

module.exports = {ticketCheck, requiredFields, sizeCheck, MODULE_BUDGET};
