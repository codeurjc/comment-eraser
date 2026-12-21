// YAML comments (Spring's application.yml, docker-compose.yml...).
// They are located with the lexer of the "yaml" library (a "#" inside a string
// or a "|" literal block is not a comment) and the result must load exactly
// the same data as the original.

import { Lexer, CST, parseAllDocuments } from 'yaml';
import { eraseRanges } from './remove.js';

// Lexer tokens that are control markers and consume no text from the file.
const CONTROL = new Set([CST.DOCUMENT, CST.FLOW_END, CST.SCALAR]);

export function findYamlComments(text) {
  const ranges = [];
  let offset = 0;
  for (const token of new Lexer().lex(text)) {
    if (CONTROL.has(token)) continue;
    if (CST.tokenType(token) === 'comment') ranges.push({ start: offset, end: offset + token.length });
    offset += token.length;
  }
  if (offset !== text.length) throw new Error('the YAML could not be analysed');
  return ranges;
}

function load(text) {
  const docs = parseAllDocuments(text);
  const list = Array.isArray(docs) ? docs : [docs];
  const error = list.flatMap((d) => d.errors)[0];
  if (error) throw new Error(`invalid YAML: ${error.message.split('\n')[0]}`);
  return JSON.stringify(
    list.map((d) => d.toJS({ maxAliasCount: -1 })),
    (_k, v) => (typeof v === 'bigint' ? `${v}n` : v instanceof Map ? [...v] : v instanceof Set ? [...v] : v),
  );
}

/**
 * @returns {{ code: string, count: number }}
 */
export function stripYaml(text) {
  const ranges = findYamlComments(text);
  if (ranges.length === 0) return { code: text, count: 0 };
  const before = load(text);
  const result = eraseRanges(text, ranges, 'code');
  if (load(result) !== before || findYamlComments(result).length) {
    throw new Error('verification failed: removing the comments would change the YAML data');
  }
  return { code: result, count: ranges.length };
}
