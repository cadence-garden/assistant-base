// Which options of a known reader are known to read only. Everything else is held.
//
// This is no second list of readers (card of `effect` 2, N8): which program reads is decided by the installed hook alone,
// before anybody looks here. This file can only hold something back. A program without an entry passes without options.

// No option of these writes a file or starts a program.
const ANY = new Set(['cat', 'type', 'head', 'tail', 'wc', 'cut', 'nl', 'od', 'cmp', 'comm', 'diff', 'ls', 'dir', 'stat', 'jq', 'hexdump', 'strings',
  'sha1sum', 'sha256sum', 'md5sum', 'cksum', 'echo', 'printf', 'test', '[', 'cd', 'pushd', 'set-location', 'sl', 'for', 'in', 'case', 'select',
  'cygpath', 'wslpath', 'realpath', 'readlink', 'dirname', 'basename', 'get-content', 'gc', 'get-childitem', 'gci', 'get-item', 'gi', 'select-string',
  'sls', 'test-path', 'get-filehash', 'format-hex', 'measure-object', 'resolve-path', 'rvpa', 'join-path', 'convert-path', 'split-path',
  'write-output', 'write-host']);

// `flags`: short options without a value. `values`: short options with one, in the same word or the next. `long`: whole names, never cut short.
// `most`: how many words may stand there besides options; one more would be a file to write to.
const GREP = { flags: 'ivwxclLnHhoqsrREFGPzabUy0123456789', values: 'efmABCdD', long: 'include exclude exclude-dir color colour ignore-case invert-match count line-number files-with-matches files-without-match only-matching recursive extended-regexp fixed-strings perl-regexp word-regexp line-regexp max-count after-context before-context context no-filename with-filename text null quiet silent no-messages regexp' };
const DIFF = 'stat numstat shortstat name-only name-status cached staged color no-color word-diff unified summary patch no-patch raw no-renames find-renames ignore-all-space ignore-space-change check exit-code quiet diff-filter no-ext-diff no-textconv minimal relative text';
const LOG = { flags: 'pusMwbz0123456789', values: 'nUSGL', long: `${DIFF} oneline graph all decorate no-decorate max-count skip since until after before author grep format pretty date reverse first-parent merges no-merges follow abbrev-commit branches tags remotes` };
const PROGRAMS = {
  grep: GREP, egrep: GREP, fgrep: GREP,
  rg: { flags: 'ivwxclnNHIoqsSFPUuap0', values: 'efgtTmABCrjMd', long: 'files hidden no-ignore glob iglob type type-not count files-with-matches files-without-match ignore-case smart-case line-number no-line-number no-heading heading multiline fixed-strings json sort max-depth context after-context before-context max-count only-matching color vimgrep stats word-regexp pcre2 replace' },
  sort: { flags: 'bdfghiMnrRuVcCszm', values: 'kSt', long: 'reverse numeric-sort unique key field-separator ignore-case version-sort human-numeric-sort check stable general-numeric-sort zero-terminated' },
  uniq: { flags: 'cduiz', values: 'fsw', long: 'count repeated unique ignore-case', most: 1 },
  xxd: { flags: 'bpiu', values: 'lscg', long: '', most: 1 },
  sed: { flags: 'nErsuz', values: 'el', long: 'quiet silent expression regexp-extended separate null-data' },
  awk: { flags: '', values: 'Fv', long: '' }, gawk: { flags: '', values: 'Fv', long: '' },
  file: { flags: 'biLhz', values: '', long: 'brief mime mime-type mime-encoding dereference' },
  less: { flags: 'NRSFXieEq', values: '', long: '' },
};
const GIT = {
  diff: { flags: 'pusMwbzR', values: 'USG', long: DIFF },
  log: LOG, show: LOG,
  status: { flags: 'sbvzu', values: '', long: 'short branch porcelain long ignored untracked-files show-stash ahead-behind no-ahead-behind' },
  blame: { flags: 'wselfpt', values: 'LMC', long: 'date porcelain' },
  'ls-files': { flags: 'cdmosztiuv', values: 'x', long: 'cached deleted modified others ignored stage unmerged exclude-standard error-unmatch full-name exclude directory' },
  grep: { flags: 'nilLcwvhHoEFPqz', values: 'eABCm', long: 'cached untracked count line-number name-only files-with-matches ignore-case fixed-strings extended-regexp perl-regexp word-regexp heading break and or not all-match max-depth max-count' },
  'rev-parse': { flags: 'q', values: '', long: 'show-toplevel show-prefix show-cdup abbrev-ref short verify git-dir absolute-git-dir git-common-dir is-inside-work-tree is-bare-repository quiet symbolic-full-name branches tags remotes all' },
  'cat-file': { flags: 'ptse', values: '', long: '' },
};

// Are all options of these words known?
function known(args, { flags, values, long, most = Infinity }) {
  const names = new Set(long.split(' '));
  let plain = 0;
  for (let i = 0; i < args.length; i += 1) {
    const one = args[i];
    if (one === '--') { plain += args.length - i - 1; break; }
    if (one.startsWith('--')) { if (!names.has(one.slice(2).split('=')[0])) return false; continue; }
    if (one.startsWith('+')) return false; // `less +!command`
    if (!one.startsWith('-') || one === '-') { plain += 1; continue; }
    const letters = [...one.slice(1)], at = letters.findIndex(letter => !flags.includes(letter));
    if (at < 0) continue;
    if (!values.includes(letters[at])) return false;
    if (at === letters.length - 1) i += 1; // the value is the next word
  }
  return plain <= most;
}

// Git: before its own word only the pager switched off. `-c` can name a program to start.
function git(args) {
  const i = args.findIndex(one => one !== '--no-pager' && one !== '-P');
  return i >= 0 && Object.hasOwn(GIT, args[i] ?? '') && known(args.slice(i + 1), GIT[args[i]]);
}

const NONE = { flags: '', values: '', long: '' };

export function readingOptions(p, args) {
  if (p === 'git') return git(args);
  if (p === 'perl') return false; // it runs any script; the hook judges it by its options and is silent otherwise
  // With the name of a member instead of a block, PowerShell calls it for every file.
  if (['foreach-object', 'foreach', '%'].includes(p)) return args.every(one => /^-(begin|process|end)$/i.test(one));
  if (p === 'sort' && args.some(one => /^\/[a-z+]+(:|$)/i.test(one))) return false; // Windows: `sort a /o b`
  return ANY.has(p) || known(args, Object.hasOwn(PROGRAMS, p) ? PROGRAMS[p] : NONE);
}

// A variable set for one command can name a program to start (`GIT_PAGER=…`). These only change how something is shown.
const SHOWN = new Set(['LC_ALL', 'LC_CTYPE', 'LC_COLLATE', 'LANG', 'TZ', 'NO_COLOR', 'COLUMNS']);
export function harmlessVariables(words) {
  const names = [];
  for (const one of words) {
    const name = /^([A-Za-z_]\w*)=/.exec(one)?.[1];
    if (name) names.push(name); else if (one !== 'env') return names.every(each => SHOWN.has(each));
  }
  return true; // nothing is started with them
}
