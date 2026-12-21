import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { stripJs } from './js.js';
import { stripCss } from './css.js';
import { stripHtml } from './html.js';
import { stripJava } from './java.js';
import { stripProperties } from './properties.js';
import { stripYaml } from './yaml.js';
import { stripXml } from './xml.js';

const JS_EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx']);
const TEMPLATE_EXT = {
  '.html': undefined, // depends on the project's template engine
  '.htm': undefined,
  '.mustache': 'mustache',
  '.hbs': 'handlebars',
  '.handlebars': 'handlebars',
  '.ejs': 'ejs',
  '.njk': 'nunjucks',
  '.nunjucks': 'nunjucks',
};
const STRIPPERS = {
  '.css': stripCss,
  '.java': stripJava,
  '.properties': stripProperties,
  '.yml': stripYaml,
  '.yaml': stripYaml,
  '.xml': stripXml,
};

/** Files that mark the root of a project (Node, Maven, Gradle). */
export const PROJECT_MANIFESTS = ['package.json', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'];

// package.json dependencies -> template engine of .html files
const NODE_ENGINES = {
  'mustache-express': 'mustache',
  mustache: 'mustache',
  'express-handlebars': 'handlebars',
  hbs: 'handlebars',
  'express-hbs': 'handlebars',
  handlebars: 'handlebars',
  ejs: 'ejs',
  nunjucks: 'nunjucks',
};
// pom.xml / build.gradle content -> template engine of .html files
// (dependency coordinates only, so that e.g. a repository URL mentioning "thymeleaf" does not count)
const JVM_ENGINES = [
  [/spring-boot-starter-thymeleaf|org\.thymeleaf\b|thymeleaf-spring\d/i, 'thymeleaf'],
  [/spring-boot-starter-mustache|\bjmustache\b/i, 'mustache'],
];

// Directories that are never processed (dependencies and build output).
const SKIP_DIRS = new Set(['node_modules', '.git', 'target', 'build', 'dist', '.gradle', '.next', 'coverage']);
const MAX_SIZE = 5 * 1024 * 1024;

export function isSupported(file) {
  const base = path.basename(file);
  if (/\.min\.(js|css)$/i.test(base)) return false; // minified third-party libraries
  const ext = path.extname(base).toLowerCase();
  return JS_EXT.has(ext) || ext in TEMPLATE_EXT || ext in STRIPPERS;
}

/** Root of a project, or of a monorepo with projects in subdirectories (backend/, frontend/...). */
export function isProjectRoot(dir) {
  const hasManifest = (d) => PROJECT_MANIFESTS.some((m) => fs.existsSync(path.join(d, m)));
  if (hasManifest(dir)) return true;
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .some((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name) && hasManifest(path.join(dir, e.name)));
}

/** Template engines declared in the project files of a directory. */
function enginesDeclaredIn(dir) {
  const engines = new Set();
  const read = (f) => {
    try {
      return fs.readFileSync(path.join(dir, f), 'utf8');
    } catch {
      return null;
    }
  };
  const pkg = read('package.json');
  if (pkg) {
    try {
      const json = JSON.parse(pkg);
      for (const dep of Object.keys({ ...json.devDependencies, ...json.dependencies })) {
        if (NODE_ENGINES[dep]) engines.add(NODE_ENGINES[dep]);
      }
    } catch {
      // invalid package.json: provides no information
    }
  }
  for (const f of ['pom.xml', 'build.gradle', 'build.gradle.kts']) {
    const content = read(f);
    if (!content) continue;
    // Commented-out dependencies (e.g. an old Thymeleaf one) must not count.
    const active = f === 'pom.xml' ? withoutXmlComments(content) : withoutGradleComments(content);
    for (const [re, engine] of JVM_ENGINES) if (re.test(active)) engines.add(engine);
  }
  return engines;
}

const withoutXmlComments = (xml) => xml.replace(/<!--[\s\S]*?-->/g, '');
// "//" preceded by ":" is part of a URL (https://...), not a comment.
const withoutGradleComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/**
 * Decides the template engine of the .html files in each directory, merging
 * what is declared in the package.json / pom.xml / build.gradle files from
 * that directory up to the root (so it works with monorepos and multi-module
 * projects).
 */
export function createEngineResolver(root) {
  const declared = new Map();
  const declaredIn = (dir) => {
    if (!declared.has(dir)) declared.set(dir, enginesDeclaredIn(dir));
    return declared.get(dir);
  };
  const warned = new Set();
  return (file) => {
    const engines = new Set();
    let dir = path.dirname(path.join(root, file));
    for (;;) {
      for (const e of declaredIn(dir)) engines.add(e);
      if (path.relative(root, dir) === '' || dir === path.dirname(dir)) break;
      dir = path.dirname(dir);
    }
    if (engines.size === 1) return { engine: [...engines][0] };
    if (engines.size > 1) {
      const key = [...engines].sort().join(', ');
      const warning = warned.has(key)
        ? undefined
        : `several template engines (${key}): only HTML comments are removed from the affected .html files`;
      warned.add(key);
      return { engine: null, warning };
    }
    return { engine: null };
  };
}

/** Project files: those known to git (honouring .gitignore) or found by walking the directory. */
export function listFiles(root) {
  let files;
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 256 * 1024 * 1024,
    });
    files = [...new Set(out.toString('utf8').split('\0').filter(Boolean))];
  } catch {
    files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.')) walk(rel);
        } else if (entry.isFile()) {
          files.push(rel);
        }
      }
    };
    walk('');
  }
  return files
    .filter((f) => !f.split('/').slice(0, -1).some((part) => SKIP_DIRS.has(part)))
    .filter(isSupported)
    .sort();
}

/** Engine of an .html file: the project's one, or Thymeleaf if the file declares it. */
function htmlEngineFor(text, projectEngine) {
  if (/xmlns:th\s*=\s*["']http:\/\/www\.thymeleaf\.org/i.test(text)) return 'thymeleaf';
  return projectEngine;
}

/**
 * Removes the comments from a text according to the file type.
 * Throws an exception if it cannot do so with complete safety.
 * @returns {{ code: string, count: number, warnings: string[] }}
 */
export function stripSource(text, file, projectEngine = null) {
  const ext = path.extname(file).toLowerCase();
  if (JS_EXT.has(ext)) return { warnings: [], ...stripJs(text, ext) };
  if (ext in STRIPPERS) return { warnings: [], ...STRIPPERS[ext](text) };
  if (ext in TEMPLATE_EXT) return stripHtml(text, TEMPLATE_EXT[ext] ?? htmlEngineFor(text, projectEngine));
  throw new Error(`unsupported file type: ${ext}`);
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * Processes a file and, unless dryRun, rewrites it in place.
 * @returns {{ file, status: 'changed'|'unchanged'|'skipped', count?, reason?, warnings: string[] }}
 */
export function processFile(root, file, { engine = null, dryRun = false } = {}) {
  const abs = path.join(root, file);
  try {
    const st = fs.lstatSync(abs);
    if (!st.isFile()) return { file, status: 'unchanged', warnings: [] };
    if (st.size > MAX_SIZE) return { file, status: 'skipped', reason: 'file too large', warnings: [] };

    let text;
    try {
      text = utf8.decode(fs.readFileSync(abs));
    } catch {
      return { file, status: 'skipped', reason: 'not UTF-8 encoded', warnings: [] };
    }
    const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
    const { code, count, warnings } = stripSource(text.slice(bom.length), file, engine);
    if (count === 0 || bom + code === text) return { file, status: 'unchanged', warnings };
    if (!dryRun) fs.writeFileSync(abs, bom + code, 'utf8');
    return { file, status: 'changed', count, warnings };
  } catch (e) {
    return { file, status: 'skipped', reason: e.message, warnings: [] };
  }
}
