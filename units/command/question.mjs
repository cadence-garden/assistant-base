// The command that calls the unit `question`. Cards: card-question-command.md, and card.md for a permission. It decides
// nothing: it brings what the unit wants with every call, for a permission also the settings and the text of the file, and
// lays each message where the next chat finds it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { permissionEntry, step } from '../question/index.mjs';
import { PLACE, findStation, need, readInput, record, saveStation, sha, write } from './station.mjs';

const OPERATIONS = ['ask', 'receive', 'judge', 'permission', 'person', 'cancel', 'gone', 'status'];
const SETTINGS = '.cadence/hooks/config.json';

// The line for the chat is a card in the short form that the hook `ticket-channel` lets through: a question card for a
// question, a filled callback for all that comes back or takes a question back.
// A message is saved under the sum of its bytes, so it cannot change without being noticed.
function post(root, from, { to, kind, card }) {
  const text = `${JSON.stringify({ from, to, kind, card }, null, 2)}\n`, sum = sha(text), place = `${PLACE}/messages/${sum}.json`;
  const file = path.join(root, place);
  if (!fs.existsSync(file) || sha(fs.readFileSync(file)) !== sum) write(file, text);
  const what = `kind=${kind} request=${card.question.requestId} place=${place} sha256=${sum}`;
  return kind === 'call' ? `Question card. Question: ${what} sources_checked: they stand in the saved card` : `Callback: resume ${to}. Result: ${what}`;
}

function collect(root, place, me) {
  const file = path.resolve(root, place), name = path.relative(path.join(root, PLACE, 'messages'), file);
  need(/^[0-9a-f]{64}\.json$/.test(name), `receive: ${place} is no message; a message lies directly in ${PLACE}/messages/ and is named <sum>.json`);
  need(fs.lstatSync(file, { throwIfNoEntry: false })?.isFile(), `receive: no message lies at ${place}`);
  const bytes = fs.readFileSync(file);
  need(name === `${sha(bytes)}.json`, `receive: the message at ${place} no longer fits its sum; ask the sender to send it again`);
  let message;
  try { message = JSON.parse(bytes.toString('utf8')); } catch { throw new Error(`receive: the message at ${place} is no JSON`); }
  need(record(message) && typeof message.to === 'string', `receive: the message at ${place} names no receiver`);
  need(message.to === me, `receive: this message is for ${message.to}, not for ${me}`);
  return { from: message.from, kind: message.kind, card: message.card };
}

// The text of a file, and whether it lies in the project after every link is followed. Outside, nothing is read.
const readerOf = root => (file) => {
  try {
    const real = fs.realpathSync.native(path.resolve(root, file)), way = path.relative(fs.realpathSync.native(root), real);
    if (way === '..' || way.startsWith(`..${path.sep}`) || path.isAbsolute(way)) return { inside: false, content: null };
    return { inside: true, content: new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(real)) };
  } catch { return { inside: null, content: null }; }
};

function settingsOf(root) { try { return readInput(root, SETTINGS); } catch { return null; } }

// The saved questions may hold private words, so they do not belong into the repository.
function warnWhenNotIgnored(root) {
  const { status } = spawnSync('git', ['check-ignore', '--quiet', `${PLACE}/messages/x.json`], { cwd: root, windowsHide: true, timeout: 10_000 });
  if (status === 1) process.stderr.write(`warning: ${PLACE}/ is not ignored by git; add this line to .gitignore: ${PLACE}/\n`);
}

export async function question({ root, operation, file, station: address }) {
  if (operation === 'station') {
    need(file !== null, 'station: a file with owner, address, up and down is needed');
    const saved = await saveStation(root, readInput(root, file));
    warnWhenNotIgnored(root);
    return saved;
  }
  if (operation === 'permission-entry') {
    need(file !== null, 'permission-entry: a file with file and id is needed');
    return permissionEntry(readInput(root, file), readerOf(root));
  }
  need(OPERATIONS.includes(operation), `question: unknown operation ${operation ?? '(none)'}; use station, permission-entry, ${OPERATIONS.join(', ')}`);
  const { folder, owner, address: own, up, down } = findStation(root, address);
  need(file !== null || operation === 'status', `${operation}: a file is needed`);
  const input = operation === 'receive' ? collect(root, file, own) : file === null ? {} : readInput(root, file);
  const permissions = operation === 'permission' ? { settings: settingsOf(root), read: readerOf(root) } : null;
  const answer = await step({ dir: path.join(folder, 'questions'), me: { owner, address: own }, up, down: down.map(one => ({ address: one })), op: operation, input, now: new Date().toISOString(), permissions });
  if (operation !== 'status') warnWhenNotIgnored(root);
  if (Array.isArray(answer)) return answer;
  return { ...answer, messages: answer.messages.map(message => ({ ...message, send: post(root, own, message) })) };
}
