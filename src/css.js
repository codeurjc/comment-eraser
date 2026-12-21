// CSS comments (/* ... */).
// They are located with a scanner that respects strings, escapes and unquoted
// url(...). The result is verified with the PostCSS tokenizer: the token
// sequence (without comments) must be identical before and after.

import { createRequire } from 'node:module';
import { eraseRanges } from './remove.js';

const require = createRequire(import.meta.url);
const tokenizer = require('postcss/lib/tokenize');
const Input = require('postcss/lib/input');

export function findCssComments(css) {
  const ranges = [];
  const n = css.length;
  let i = 0;
  while (i < n) {
    const c = css[i];
    if (c === '\\') {
      i += 2;
    } else if (c === '"' || c === "'") {
      i++;
      while (i < n && css[i] !== c && css[i] !== '\n') i += css[i] === '\\' ? 2 : 1;
      i++;
    } else if (c === '/' && css[i + 1] === '*') {
      const e = css.indexOf('*/', i + 2);
      if (e === -1) throw new Error('unterminated CSS comment');
      ranges.push({ start: i, end: e + 2 });
      i = e + 2;
    } else if ((c === 'u' || c === 'U') && /^url\(/i.test(css.slice(i, i + 4)) && !/[\w-]/.test(css[i - 1] ?? '')) {
      let j = i + 4;
      while (j < n && /\s/.test(css[j])) j++;
      if (css[j] === '"' || css[j] === "'") {
        i = j;
      } else {
        while (j < n && css[j] !== ')') j += css[j] === '\\' ? 2 : 1;
        i = j + 1;
      }
    } else {
      i++;
    }
  }
  return ranges;
}

// Whitespace is not significant in CSS next to { } ; or right after "(" /
// before ")". In any other case (e.g. "a :hover" vs "a:hover") it is, and it
// must be preserved.
const NO_SPACE_BEFORE = new Set(['{', '}', ';', ')']);
const NO_SPACE_AFTER = new Set(['{', '}', ';', '(']);

function tokenSignature(css) {
  const tk = tokenizer(new Input(css));
  const tokens = [];
  while (!tk.endOfFile()) {
    const [type, value] = tk.nextToken();
    if (type === 'comment') continue;
    if (type === 'space') {
      if (tokens.length && tokens.at(-1).type !== 'space') tokens.push({ type });
    } else {
      tokens.push({ type, value });
    }
  }
  if (tokens.at(-1)?.type === 'space') tokens.pop();
  return tokens
    .filter((t, i) => t.type !== 'space' || !(NO_SPACE_AFTER.has(tokens[i - 1].type) || NO_SPACE_BEFORE.has(tokens[i + 1].type)))
    .map((t) => (t.type === 'space' ? ' ' : `${t.type}:${t.value}`))
    .join('\u0000');
}

/**
 * @param {{ keep?: (commentText: string) => boolean }} options  comments to keep
 * @returns {{ code: string, count: number }}
 */
export function stripCss(css, { keep } = {}) {
  const ranges = findCssComments(css).filter((r) => !keep?.(css.slice(r.start, r.end)));
  if (ranges.length === 0) return { code: css, count: 0 };

  let before;
  try {
    before = tokenSignature(css);
  } catch (e) {
    throw new Error(`invalid CSS: ${e.reason ?? e.message}`);
  }
  const result = eraseRanges(css, ranges, 'code');
  if (tokenSignature(result) !== before) {
    throw new Error('verification failed: removing the comments would change the CSS tokens');
  }
  return { code: result, count: ranges.length };
}
