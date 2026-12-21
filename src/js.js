// JavaScript / TypeScript / JSX (React) comments.
// Comments are located with a real parser (@babel/parser), so strings,
// template literals and regular expressions are never mistaken for comments.
// The result is then parsed again and its AST compared with the original one:
// if they differ in the slightest, the file is left untouched.
//
// In JSX, a child that only contains a comment ({/* ... */}) is removed
// entirely. If that would change the element's children (because of JSX
// whitespace rules), only the comment is removed, leaving "{}".

import { parse } from '@babel/parser';
import { eraseRanges } from './remove.js';

const BASE_OPTIONS = {
  sourceType: 'unambiguous',
  allowReturnOutsideFunction: true,
  allowAwaitOutsideFunction: true,
  allowImportExportEverywhere: true,
  allowSuperOutsideMethod: true,
  allowUndeclaredExports: true,
  errorRecovery: false,
  attachComment: false,
};

function pluginSets(ext) {
  switch (ext) {
    case '.ts':
    case '.mts':
    case '.cts':
      return [['typescript']];
    case '.tsx':
      return [['typescript', 'jsx']];
    case '.jsx':
      return [['jsx']];
    default:
      return [[], ['jsx']];
  }
}

function parseWith(code, plugins) {
  return parse(code, { ...BASE_OPTIONS, plugins });
}

function parseAny(code, ext) {
  let firstError;
  for (const plugins of pluginSets(ext)) {
    try {
      return { ast: parseWith(code, plugins), plugins };
    } catch (e) {
      firstError ??= e;
    }
  }
  throw new Error(`cannot be parsed as JavaScript: ${firstError.message}`);
}

// ---------- AST fingerprint, independent of positions and comments ----------

const IGNORED_KEYS = new Set([
  'start', 'end', 'loc', 'range', 'comments', 'leadingComments',
  'trailingComments', 'innerComments', 'tokens', 'errors',
]);

const isEmptyJsxContainer = (n) => n?.type === 'JSXExpressionContainer' && n.expression?.type === 'JSXEmptyExpression';

/** Text of a JSX child as React sees it (same algorithm as Babel). */
function cleanJsxText(value) {
  const lines = value.split(/\r\n|\n|\r/);
  let lastNonEmptyLine = 0;
  lines.forEach((line, i) => {
    if (/[^ \t]/.test(line)) lastNonEmptyLine = i;
  });
  let str = '';
  lines.forEach((line, i) => {
    let trimmed = line.replace(/\t/g, ' ');
    if (i !== 0) trimmed = trimmed.replace(/^[ ]+/, '');
    if (i !== lines.length - 1) trimmed = trimmed.replace(/[ ]+$/, '');
    if (trimmed) {
      if (i !== lastNonEmptyLine) trimmed += ' ';
      str += trimmed;
    }
  });
  return str;
}

function normalizeJsxChildren(children) {
  const out = [];
  for (const child of children) {
    if (isEmptyJsxContainer(child)) continue; // produces no child
    if (child.type === 'JSXText') {
      const value = cleanJsxText(child.value);
      if (value) out.push({ type: 'JSXText', value });
    } else {
      out.push(child);
    }
  }
  return out;
}

function fingerprint(ast) {
  return JSON.stringify(ast, function (key, value) {
    if (IGNORED_KEYS.has(key)) return undefined;
    if (typeof value === 'bigint') return `${value}n`;
    if (key === 'extra' && value && typeof value === 'object') {
      const kept = {};
      for (const [k, v] of Object.entries(value)) {
        if (!/Start$|^trailingComma/.test(k)) kept[k] = v;
      }
      return kept;
    }
    if (key === 'children' && Array.isArray(value) && (this.type === 'JSXElement' || this.type === 'JSXFragment')) {
      return normalizeJsxChildren(value);
    }
    return value;
  });
}

/** JSX children that only contain comments: {/* ... *\/} */
function findEmptyJsxContainers(ast) {
  const found = [];
  const visit = (node, key) => {
    if (Array.isArray(node)) {
      for (const n of node) visit(n, key);
      return;
    }
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    // "markup" mode: no separator is inserted when removing it (in JSX it would be text)
    if (key === 'children' && isEmptyJsxContainer(node)) found.push({ start: node.start, end: node.end, mode: 'markup' });
    for (const [k, v] of Object.entries(node)) {
      if (v && typeof v === 'object' && !IGNORED_KEYS.has(k) && k !== 'extra') visit(v, k);
    }
  };
  visit(ast.program, null);
  return found;
}

/**
 * @param {string} code
 * @param {string} ext  file extension (decides whether TypeScript/JSX is accepted)
 * @param {{ keep?: (commentText: string) => boolean }} options  comments to keep
 * @returns {{ code: string, count: number }}
 */
export function stripJs(code, ext = '.js', { keep } = {}) {
  const { ast, plugins } = parseAny(code, ext);
  const comments = ast.comments
    .map((c) => ({ start: c.start, end: c.end }))
    .filter((c) => !keep?.(code.slice(c.start, c.end)));
  if (comments.length === 0) return { code, count: 0 };
  const keptCount = ast.comments.length - comments.length;
  const original = fingerprint(ast);

  const attempt = (ranges) => {
    const result = eraseRanges(code, ranges, 'code');
    let ast2;
    try {
      ast2 = parseWith(result, plugins);
    } catch (e) {
      throw new Error(`verification failed: the result does not parse (${e.message})`);
    }
    if (ast2.comments.length !== keptCount) throw new Error('verification failed: comments remain');
    if (fingerprint(ast2) !== original) {
      throw new Error('verification failed: removing the comments would change the AST');
    }
    return result;
  };

  // JSX {/* */} are removed entirely when possible; those that cannot be
  // removed without changing the element's children are left as "{}".
  const containers = findEmptyJsxContainers(ast).filter((ct) =>
    ast.comments.every((c) => c.end <= ct.start || c.start >= ct.end || comments.some((r) => r.start === c.start)),
  );
  const tryWith = (chosen) => {
    const inside = (c) => chosen.some((ct) => c.start >= ct.start && c.end <= ct.end);
    const ranges = [...chosen, ...comments.filter((c) => !inside(c))].sort((a, b) => a.start - b.start);
    try {
      return attempt(ranges);
    } catch {
      return null;
    }
  };
  if (containers.length) {
    const all = tryWith(containers);
    if (all !== null) return { code: all, count: comments.length };
    if (containers.length <= 100) {
      const accepted = [];
      let best = null;
      for (const ct of containers) {
        const result = tryWith([...accepted, ct]);
        if (result !== null) {
          accepted.push(ct);
          best = result;
        }
      }
      if (best !== null) return { code: best, count: comments.length };
    }
  }
  return { code: attempt(comments), count: comments.length };
}
