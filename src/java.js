// Java comments.
// They are located with the java-parser lexer/parser (the one used by
// prettier-plugin-java), so strings, char literals and text blocks
// ("""...""") are never mistaken for comments. The result is parsed again and
// its token sequence must be identical to the original one.

import { lexAndParse } from 'java-parser';
import { eraseRanges } from './remove.js';

function analyze(code) {
  try {
    const { tokens, cst } = lexAndParse(code);
    return {
      comments: cst.comments ?? [],
      tokens: tokens.filter((t) => !/Comment/.test(t.tokenType.name)).map((t) => t.image).join('\u0000'),
    };
  } catch (e) {
    throw new Error(`cannot be parsed as Java: ${e.message.split('\n')[0]}`);
  }
}

/**
 * @returns {{ code: string, count: number }}
 */
export function stripJava(code) {
  // javac translates \uXXXX escapes before parsing the code: a \u000a or a
  // \u002f could invisibly open/close comments.
  if (/\\u+00(0[aAdD]|2[aAfF])/.test(code)) {
    throw new Error('contains unicode escapes for line breaks, "*" or "/" (\\u000a, \\u002f...)');
  }
  const before = analyze(code);
  if (before.comments.length === 0) return { code, count: 0 };

  const ranges = before.comments.map((c) => ({ start: c.startOffset, end: c.endOffset + 1 }));
  const result = eraseRanges(code, ranges, 'code');

  const after = analyze(result);
  if (after.comments.length !== 0) throw new Error('verification failed: comments remain');
  if (after.tokens !== before.tokens) {
    throw new Error('verification failed: removing the comments would change the Java tokens');
  }
  return { code: result, count: ranges.length };
}
