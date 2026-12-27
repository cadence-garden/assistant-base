'use strict';
// A small made-up world for the context tests: three packages, a chain of roles and a project.
// SUBJECT names the folder of the Assistant Base that is tested; without it, the package this file lies in.
//
//   @made/extra 3.1.0   one more Patterns layer
//   @made/base  1.0.0   shared conduct, the abstract role `root`, its Patterns
//   @made/team  2.0.0   mid -> root; leaf -> mid; sibling -> root; solo (no parent)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SUBJECT = path.resolve(process.env.SUBJECT || path.join(__dirname, '..'));
const program = name => require(path.join(SUBJECT, 'lib', name + '.cjs'));
const sum = data => 'sha256:' + crypto.createHash('sha256').update(data).digest('hex');
const rev = sign => 'sha256:' + sign.repeat(64);
const REV = {root: rev('a'), rootOld: rev('b'), rootOldest: rev('c'), mid: rev('d'), midOld: rev('e'), unknown: rev('f')};
const BASE = '@made/base', TEAM = '@made/team', EXTRA = '@made/extra';

const made = [];
function folder(name) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
}
process.on('exit', () => { for (const dir of made) fs.rmSync(dir, {recursive: true, force: true}); });

const module_ = (id, triggers, file, requires = [], more = {}) => ({id, triggers, resources: [file], requires, ...more});
const budget = () => ({maxCoreBytes: 4096, maxCoreResources: 1, maxModuleBytes: 4096});

function plan() {
  const leafModules = [
    module_('leaf.draft', ['draft', 'draft.write'], 'agents/leaf/draft.md', ['leaf.style']),
    module_('leaf.style', ['style.check'], 'agents/leaf/style.md'),
    module_('leaf.send', ['send.now'], 'agents/leaf/send.md'),
  ];
  const siblingModules = [module_('sibling.read', ['read.source'], 'agents/sibling/read.md')];
  const scoped = (id, capability) => ({
    when: {capabilityIds: [capability]}, entry: `agents/${id}/core.md`, context: [], delegation: [],
    interface: [`agents/${id}/interface.md`], contextMap: `agents/${id}/map.json`,
  });
  return {
    extra: {name: EXTRA, version: '3.1.0', files: ['house/house.md'], maps: {}, manifest: {}},
    base: {
      name: BASE, version: '1.0.0',
      files: ['shared/core.md', 'shared/writing.md', 'shared/storage.md', 'agents/root/core.md', 'agents/root/start.md',
        'agents/root/cards.md', 'agents/root/cost.md', 'agents/root/helper.md', 'agents/root/senior.md', 'patterns/ask.md'],
      maps: {'agents/root/map.json': {
        version: 1, core: ['agents/root/core.md'],
        modules: [
          module_('root.start', ['role.start'], 'agents/root/start.md'),
          module_('root.cards', ['request.receive', 'question.send'], 'agents/root/cards.md'),
          module_('root.cost', ['cost.resolve'], 'agents/root/cost.md'),
          module_('root.helper', ['helper.prepare'], 'agents/root/helper.md', ['root.cost']),
          module_('root.senior', ['question.answer'], 'agents/root/senior.md', ['root.cards'], {when: {roleTrait: 'mindset:senior'}}),
        ],
        budget: budget(),
        layer: {
          id: 'root', invocation: {always: ['role.start'], capability: ['request.receive']},
          definition: {source: 'made/base', revision: REV.root},
          priorRevisions: [{revision: REV.rootOld}, {revision: REV.rootOldest}],
          patterns: [
            {layer: 'public', owner: BASE, version: '1.0.0', resources: ['patterns/ask.md']},
            {layer: 'internal', owner: EXTRA, version: '3.1.0', resources: ['house/house.md']},
          ],
        },
      }},
      manifest: {
        contextualConduct: {version: 1, core: ['shared/core.md'], modules: [
          module_('writing', ['text.write'], 'shared/writing.md', ['storage']),
          module_('storage', ['file.save'], 'shared/storage.md'),
        ]},
        roles: [{id: 'root', entry: 'agents/root/core.md', context: [], delegation: [], abstract: true, contextMap: 'agents/root/map.json'}],
      },
    },
    team: {
      name: TEAM, version: '2.0.0',
      files: ['agents/mid/core.md', 'agents/mid/review.md', 'agents/leaf/core.md', 'agents/leaf/interface.md', 'agents/leaf/draft.md',
        'agents/leaf/style.md', 'agents/leaf/send.md', 'agents/sibling/core.md', 'agents/sibling/interface.md', 'agents/sibling/read.md',
        'agents/solo/core.md', 'skills/draft.md', 'skills/count.md'],
      maps: {
        'agents/mid/map.json': {
          version: 1, core: ['agents/mid/core.md'], modules: [module_('mid.review', ['review.ask'], 'agents/mid/review.md')], budget: budget(),
          layer: {id: 'mid', definition: {source: 'made/team', revision: REV.mid}, priorRevisions: [{revision: REV.midOld}]},
        },
        'agents/leaf/map.json': {version: 1, core: ['agents/leaf/core.md'], modules: leafModules, budget: budget()},
        'agents/sibling/map.json': {version: 1, core: ['agents/sibling/core.md'], modules: siblingModules, budget: budget()},
      },
      manifest: {
        contextualConduct: {version: 1, core: [], modules: [...structuredClone(leafModules), ...structuredClone(siblingModules)]},
        roles: [
          {id: 'mid', entry: 'agents/mid/core.md', context: [], delegation: [], contextMap: 'agents/mid/map.json', extends: {id: 'root', revision: REV.root}},
          {id: 'leaf', entry: 'agents/leaf/core.md', context: [], delegation: [], interface: ['agents/leaf/interface.md'], extends: {id: 'mid', revision: REV.mid}, contextual: scoped('leaf', 'draft')},
          {id: 'sibling', entry: 'agents/sibling/core.md', context: [], delegation: [], interface: ['agents/sibling/interface.md'], extends: {id: 'root', revision: REV.root}, contextual: scoped('sibling', 'read')},
          {id: 'solo', entry: 'agents/solo/core.md', context: [], delegation: []},
        ],
        capabilities: [
          {id: 'draft', actor: 'leaf', status: 'active', entry: 'skills/draft.md', context: []},
          {id: 'count', actor: 'solo', status: 'active', entry: 'skills/count.md', context: []},
        ],
      },
    },
    patterns: {mode: 'made', public: {name: BASE, version: '1.0.0', mount: 'patterns/'}, internal: {name: EXTRA, version: '3.1.0', mount: 'house/'}, overlay: {}},
    project: {'AGENTS.md': 'Rules of this project.\n', 'notes/house-style.md': 'Write short.\n'},
  };
}

function write(root, file, text) {
  const at = path.join(root, file);
  fs.mkdirSync(path.dirname(at), {recursive: true});
  fs.writeFileSync(at, text);
}

// change(plan) spoils or extends the plan before the packages are written, so the checksums are right.
// spoil() and remove() work on written packages, so the checksums no longer fit.
function world(change = () => {}) {
  const p = plan();
  change(p);
  const root = folder('context-world-'), project = path.join(root, 'project');
  for (const key of ['extra', 'base', 'team']) {
    const one = p[key], dir = path.join(root, key), files = [], texts = {};
    for (const file of one.files) texts[file] = `# ${file} of ${one.name}\n`;
    for (const [file, map] of Object.entries(one.maps)) texts[file] = JSON.stringify(map, null, 2) + '\n';
    for (const [file, text] of Object.entries(texts)) {
      write(path.join(dir, 'payload'), file, text);
      files.push({path: file, owner: one.name, sha256: sum(text).slice(7)});
    }
    write(dir, 'package.json', JSON.stringify({name: one.name, version: one.version}));
    write(dir, 'package-manifest.json', JSON.stringify({schemaVersion: 2, name: one.name, version: one.version, entrypoints: {}, ...one.manifest, files}));
  }
  for (const [file, text] of Object.entries(p.project)) write(project, file, text);
  const place = (key, file) => path.join(root, key, 'payload', file);
  // A fresh composition, as a new start of the program sees it.
  const open = () => {
    const {createPackage} = program('resources');
    const extra = createPackage({directory: path.join(root, 'extra')});
    const base = createPackage({directory: path.join(root, 'base'), dependencies: [extra], patterns: p.patterns});
    return createPackage({directory: path.join(root, 'team'), dependencies: [base]});
  };
  return {
    root, project, open, place,
    spoil: (key, file) => fs.appendFileSync(place(key, file), 'x'),
    remove: (key, file) => fs.rmSync(place(key, file)),
    role: (roleId, options = {}) => open().resolveRole({consumer: project, roleId, ...options}),
    task: (capabilityId, options = {}) => open().resolveContext({consumer: project, capabilityId, ...options}),
    conduct: (options = {}) => open().resolveConduct({consumer: project, ...options}),
  };
}

const roleOf = (p, id) => [...p.base.manifest.roles, ...p.team.manifest.roles].find(r => r.id === id);
const mapOf = (p, id) => ({...p.base.maps, ...p.team.maps})[`agents/${id}/map.json`];
const paths = answer => answer.resources.map(r => r.path);
const pinOf = (answer, id) => answer.inheritance?.chain.find(l => l.id === id)?.pin;

// The error of a call that must be refused. An answer instead of an error is told apart, never a crash of the test.
function refusal(call) {
  let answer;
  try { answer = call(); } catch (error) { return {message: String(error.message), gap: error.gap ?? null, code: error.code ?? null}; }
  return {message: 'NOT REFUSED, loaded: ' + paths(answer).join(', '), gap: null, code: null};
}

// Every file below a folder with its checksum, to show that a call wrote nothing.
const snapshot = dir => fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(e => e.isFile())
  .map(e => path.join(e.parentPath, e.name)).sort().map(f => f + ' ' + sum(fs.readFileSync(f)));

module.exports = {SUBJECT, program, sum, REV, BASE, TEAM, EXTRA, folder, world, roleOf, mapOf, paths, pinOf, refusal, snapshot};
