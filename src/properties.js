// Comments in .properties files (Spring's application.properties...).
// According to java.util.Properties, a line is a comment if its first
// non-blank character is "#" or "!", unless it continues the previous line
// (ended with an odd number of "\"). There are no end-of-line comments: in
// "key=value # x", the "# x" is part of the value.

import { eraseRanges } from './remove.js';

const LINE = /[^\r\n]*(\r\n|\r|\n|$)/g;
const endsWithOddBackslashes = (s) => (/\\+$/.exec(s)?.[0].length ?? 0) % 2 === 1;

export function findPropertiesComments(text) {
  const ranges = [];
  let continuing = false;
  for (const m of text.matchAll(LINE)) {
    if (m[0] === '' && m.index === text.length) break;
    const line = m[0].replace(/\r?\n$|\r$/, '');
    if (continuing) {
      continuing = endsWithOddBackslashes(line);
      continue;
    }
    const indent = /^[ \t\f]*/.exec(line)[0].length;
    const first = line[indent];
    if (first === '#' || first === '!') {
      ranges.push({ start: m.index + indent, end: m.index + line.length });
    } else if (first !== undefined) {
      continuing = endsWithOddBackslashes(line);
    }
  }
  return ranges;
}

/** Logical (non-comment) lines of the file, for verification. */
function logicalLines(text) {
  const result = [];
  let logical = null;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/^[ \t\f]+/, '');
    if (logical === null && (line === '' || line[0] === '#' || line[0] === '!')) continue;
    const odd = endsWithOddBackslashes(line);
    logical = (logical ?? '') + (odd ? line.slice(0, -1) : line);
    if (!odd) {
      result.push(logical);
      logical = null;
    }
  }
  if (logical !== null) result.push(logical);
  return result.join('\n');
}

/**
 * @returns {{ code: string, count: number }}
 */
export function stripProperties(text) {
  const ranges = findPropertiesComments(text);
  if (ranges.length === 0) return { code: text, count: 0 };
  const result = eraseRanges(text, ranges, 'code');
  if (logicalLines(result) !== logicalLines(text) || findPropertiesComments(result).length) {
    throw new Error('verification failed: removing the comments would change the properties');
  }
  return { code: result, count: ranges.length };
}
