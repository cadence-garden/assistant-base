// The one place that names the hooks whose functions `effect` asks. They only look at a call and change nothing.
import guard from '../hooks/config-guard.cjs';
import lib from '../hooks/hook-lib.cjs';
import shell from '../hooks/shell-parse.cjs';
import { harmlessVariables, readingOptions } from './options.mjs';
import writer from '../hooks/sole-writer.cjs';

export const { targetsOf } = guard;
export const { projectRoot } = lib;
export const { writesOf } = writer;

const LOOKING = ['Read', 'Grep', 'Glob'];
const NOWHERE = /^(\/dev\/null|nul|\$null|&\d+)$/i;
// `>&` with a file behind it; the parser keeps no target for it. A number, `-` and /dev/null are no file.
const JOINED = />&(?!\s*(\d+|-|\/dev\/null)(?=[\s;|&)}"'`]|$))/;

const quoted = word => `'${word.replaceAll("'", "'\\''")}'`;

// Does the hook know this program as a mere reader? Its list is not repeated here: the hook lets a program have the
// name of a protected file only if it is on that list. So the question is asked with such a name behind the command.
// It is asked three times, because some programs take the place to write to as `of=<file>` (dd) or `-t <folder>` (cp).
function reader(words, root) {
  const file = `${root}/.cadence/hooks/config.json`;
  const [program, ...rest] = words;
  const asked = [[...words, file], [...words, `of=${file}`]];
  if (rest[0] && !/^git(\.exe)?$/i.test(program)) asked.push([program, '-t', file, ...rest]); // the hook takes the first -t; git has its word there
  return asked.every(call => !targetsOf({ tool_name: 'Bash', tool_input: { command: call.map(quoted).join(' ') }, cwd: root }, root).length);
}

// The parser leaves out a part without a word when it cannot see what runs there: a shell that gets its commands
// through a pipe or a file (`echo 'rm x' | bash`), or commands nested too deep. The same for a variable set for one command.
const SHELL = /(^|[\\/])(bash|sh|zsh|dash|ksh|ash|pwsh|powershell|cmd|eval)(\.exe)?$/i;
function hidden(command, mode, root) {
  return shell.parseScript(command, mode).some(({ words }) => words.length > 0 &&
    (!harmlessVariables(words) || !shell.expand(words.map(quoted).join(' '), mode, { cwd: root }).length || words.some(one => (/[|;&\n]/.test(one) || (/=/.test(one) && words.some(word => SHELL.test(word)))) && one !== command && hidden(one, mode, root))));
}

// Does this call only read, as far as the installed hooks know? In every doubt: no.
export function onlyReads(tool, command, root) {
  if (LOOKING.includes(tool)) return true;
  if (tool === 'Bash' || tool === 'PowerShell') {
    if (reader(['rm'], root)) return false; // the question itself does not work here
    const mode = tool === 'PowerShell' ? 'pwsh' : 'bash';
    if (JOINED.test(command) || hidden(command, mode, root)) return false;
    const parts = shell.expand(command, mode, { cwd: root }).filter(one => one.p || one.redirects?.length);
    return parts.length > 0 && parts.every(({ p, args, words, redirects = [] }) =>
      p && !redirects.some(one => one.out && !NOWHERE.test(one.target)) && readingOptions(p, args) && reader(words, root));
  }
  return guard.decide({ tool_name: tool, tool_input: {} }, {}, root).reason === 'read-only input tool';
}
