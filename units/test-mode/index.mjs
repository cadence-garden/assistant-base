// May an assistant in test mode make the call it is about to make? Card: 1-test-mode-call.md.
// Known pattern: a list of what is allowed. Everything that is not on it is refused, with a reason. Nothing is parsed:
// a command is allowed only when it equals an entry, so a second command, a redirection or another folder cannot hide in it.
const READ = ['Read', 'Grep', 'Glob'], SHELL = ['Bash', 'PowerShell'], MODES = ['none', 'test', 'broken'];
const REFUSED = {
  write: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'],
  send: ['SendMessage'],
  start: ['Agent', 'Task', 'mcp__ccd_session__start_session'],
};

const need = (ok, what) => { if (!ok) throw new Error(`test-mode: ${what}`); };
const record = v => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = v => typeof v === 'string' && v.trim() !== '';
const only = (v, names, what) => need(record(v) && Object.keys(v).length === names.length && names.every(n => Object.hasOwn(v, n)), `${what} has exactly ${names.join(', ')}`);

const allowed = () => ({ allowed: true, reason: null });
const refused = reason => ({ allowed: false, reason });

export function mayCall(input) {
  only(input, ['mode', 'commands', 'folder', 'call'], 'the input');
  const { mode, commands, folder, call } = input;
  need(MODES.includes(mode), `mode is one of ${MODES.join(', ')}`);
  need(Array.isArray(commands) && commands.every(one => typeof one === 'string'), 'commands is a list of texts');
  need(folder === null || typeof folder === 'string', 'folder is a text or null');
  if (mode === 'none') return allowed(); // outside a test an error here would stop ordinary work

  need(commands.every(text) && (folder === null || text(folder)), 'an entry of commands or the folder is empty');
  only(call, ['tool', 'input'], 'call');
  need(text(call.tool) && record(call.input), 'call.tool is a text and call.input a record');
  if (SHELL.includes(call.tool)) need(text(call.input.command), 'a shell call has a command');

  if (READ.includes(call.tool)) return allowed();
  if (mode === 'broken') return refused('broken-envelope');
  for (const [reason, tools] of Object.entries(REFUSED)) if (tools.includes(call.tool)) return refused(reason);
  if (!SHELL.includes(call.tool)) return refused('unknown-tool');
  const command = call.input.command.trim(), listed = commands.map(one => one.trim());
  const same = listed.includes(command) || (folder !== null && listed.some(one => command === `cd ${folder} && ${one}`));
  return same ? allowed() : refused('not-listed');
}
