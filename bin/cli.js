#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { listFiles, createEngineResolver, processFile, isProjectRoot, PROJECT_MANIFESTS } from '../src/index.js';
import { commitBlocker, commitFiles } from '../src/git.js';

const { version } = createRequire(import.meta.url)('../package.json');
const DEFAULT_MESSAGE = 'Remove comments';

const HELP = `comment-eraser ${version}

Removes ALL comments from an application (Node/Express, Java/Spring,
React...), modifying the files in place:

  - JavaScript / TypeScript / JSX (.js .mjs .cjs .jsx .ts .tsx ...)
  - Java (.java)
  - CSS (.css)
  - Templates (.html .htm .mustache .hbs .handlebars .ejs .njk), including
    Thymeleaf: HTML comments, template engine comments and inline <script>/<style>
  - Configuration (.properties .yml .yaml .xml)

Usage:
  comment-eraser [directory] [options]

  directory            application root (default: current directory)

Options:
  -n, --dry-run        show what would change, without modifying anything
  -c, --commit         when finished, commit the modified files to git
                       (requires no pending changes)
  -m, --message <msg>  commit message (implies --commit)
                       default: "${DEFAULT_MESSAGE}"
  -f, --force          run even if the directory does not look like a
                       project root (${PROJECT_MANIFESTS.slice(0, 3).join(', ')}...)
  -h, --help           show this help
  -v, --version        show the version

.git, node_modules, target, build, dist, whatever .gitignore excludes and
*.min.js/*.min.css files are ignored. Every file is verified before being
written; if it cannot be guaranteed that only comments are removed, the file is
left untouched and a warning is shown.
`;

function usageError(msg) {
  console.error(`${msg}\n\nUse --help to see the options.`);
  process.exit(2);
}

const opts = { dryRun: false, force: false, commit: false, message: DEFAULT_MESSAGE, dir: null };
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-h' || a === '--help') {
    process.stdout.write(HELP);
    process.exit(0);
  } else if (a === '-v' || a === '--version') {
    console.log(version);
    process.exit(0);
  } else if (a === '-n' || a === '--dry-run') opts.dryRun = true;
  else if (a === '-f' || a === '--force') opts.force = true;
  else if (a === '-c' || a === '--commit') opts.commit = true;
  else if (a === '-m' || a === '--message' || a.startsWith('--message=')) {
    const value = a.startsWith('--message=') ? a.slice('--message='.length) : args[++i];
    if (!value) usageError(`Missing commit message after ${a}`);
    opts.message = value;
    opts.commit = true;
  } else if (a.startsWith('-')) usageError(`Unknown option: ${a}`);
  else if (opts.dir === null) opts.dir = a;
  else usageError(`Only one directory is allowed ("${a}" is extra)`);
}

const root = path.resolve(opts.dir ?? '.');
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) usageError(`Directory ${root} does not exist`);
if (!opts.force && !isProjectRoot(root)) {
  usageError(
    `${root} contains no ${PROJECT_MANIFESTS.join(', ')}: it does not look like a project root.\n` +
      'Run it in the application root or use --force.',
  );
}
if (opts.commit && !opts.dryRun) {
  const blocker = commitBlocker(root);
  if (blocker) usageError(`Cannot use --commit: ${blocker}.\nCommit or discard those changes first.`);
}

const c = process.stdout.isTTY
  ? { g: (s) => `\x1b[32m${s}\x1b[0m`, y: (s) => `\x1b[33m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m` }
  : { g: (s) => s, y: (s) => s, r: (s) => s, d: (s) => s };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

console.log(c.d(`${opts.dryRun ? '[dry-run] ' : ''}${root}`));

const files = listFiles(root);
// The engine of every template is decided before any file is modified: processing
// pom.xml or package.json first must not change what the templates are taken for.
const engineOf = createEngineResolver(root);
const engines = new Map(files.filter((f) => /\.html?$/i.test(f)).map((f) => [f, engineOf(f)]));
const changedFiles = [];
let removed = 0;
let skipped = 0;
for (const file of files) {
  const { engine, warning } = engines.get(file) ?? { engine: null };
  if (warning) console.log(`${c.y('⚠')} ${warning}`);
  const r = processFile(root, file, { engine, dryRun: opts.dryRun });
  if (r.status === 'changed') {
    changedFiles.push(file);
    removed += r.count;
    const tag = engine ? `${engine}, ` : '';
    console.log(`${c.g('✔')} ${file} ${c.d(`(${tag}${plural(r.count, 'comment')})`)}`);
  } else if (r.status === 'skipped') {
    skipped++;
    console.log(`${c.y('⚠')} ${file}: ${c.y(`NOT MODIFIED: ${r.reason}`)}`);
  }
  for (const w of r.warnings) console.log(`${c.y('⚠')} ${file}: ${w}`);
}

const verb = opts.dryRun ? 'would be modified' : 'modified';
console.log(
  `\n${plural(files.length, 'file')} analysed, ${changedFiles.length} ${verb}, ${plural(removed, 'comment')} removed` +
    (skipped ? `, ${skipped} left untouched for safety` : '') +
    '.',
);

let exitCode = skipped ? 1 : 0;
if (opts.commit && opts.dryRun) {
  console.log(c.d('(dry-run: no commit is made)'));
} else if (opts.commit) {
  try {
    const { hash, committed, untracked } = commitFiles(root, changedFiles, opts.message);
    if (hash) console.log(`${c.g('✔')} Commit ${hash} "${opts.message}" with ${plural(committed, 'file')}.`);
    else console.log('Nothing to commit.');
    if (untracked) {
      console.log(`${c.y('⚠')} ${plural(untracked, 'modified file')} not tracked by git and not included in the commit.`);
    }
  } catch (e) {
    console.error(`${c.r('✖')} The commit could not be made (the files remain modified):\n${e.message}`);
    exitCode = 1;
  }
}
process.exit(exitCode);
