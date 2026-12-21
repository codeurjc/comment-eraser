// Generic removal of ranges (comments) from a text, taking care of the
// whitespace and line breaks left around them.
//
//  - Comment that fills whole lines             -> those lines are removed.
//  - Comment at the end of a line with code     -> removed together with the
//    whitespace before it (the line break is kept).
//  - Comment at the start or in the middle of code -> removed, leaving at most
//    one separator. In "code" mode (JS/CSS) a multi-line comment is replaced
//    by a line break (important for JavaScript ASI) and a single-line one by a
//    space when tokens need to be kept apart.

const HWS = /[ \t]/;
const isHws = (c) => c === ' ' || c === '\t';
const hasNewline = (s) => /[\n\r\u2028\u2029]/.test(s);

/**
 * @param {string} text
 * @param {{start:number,end:number,mode?:'code'|'markup'}[]} ranges sorted and non-overlapping
 * @param {'code'|'markup'} mode  default mode (a range may set its own)
 */
export function removeRanges(text, ranges, mode) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  let out = '';
  let cursor = 0;

  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (r.start < cursor) continue; // already removed together with its whole line

    out += text.slice(cursor, r.start);
    const multiline = hasNewline(text.slice(r.start, r.end));
    const lastNL = out.lastIndexOf('\n');
    const beforeBlank = /^[ \t]*$/.test(out.slice(lastNL + 1));

    // Look at what follows on the same line (skipping whitespace and other
    // single-line comments).
    let p = r.end;
    for (let j = i + 1; ; ) {
      while (p < text.length && isHws(text[p])) p++;
      if (j < ranges.length && ranges[j].start === p && !hasNewline(text.slice(ranges[j].start, ranges[j].end))) {
        p = ranges[j].end;
        j++;
        continue;
      }
      break;
    }
    const afterBlank = p >= text.length || text[p] === '\n' || text[p] === '\r';

    let q = r.end;
    while (q < text.length && isHws(text[q])) q++;

    if (beforeBlank && afterBlank) {
      // The line only contains comments: remove it entirely.
      out = out.slice(0, lastNL + 1);
      if (text[p] === '\r') p++;
      if (text[p] === '\n') p++;
      cursor = p;
      // Avoid leaving two consecutive blank lines (or blank lines at the start).
      if (out === '' || /(^|\n)[ \t]*\r?\n$/.test(out)) {
        let m;
        const blank = /^[ \t]*\r?\n/;
        while ((m = blank.exec(text.slice(cursor, cursor + 200))) && m[0].length) cursor += m[0].length;
      }
    } else if (afterBlank) {
      // Comment at the end of a line with content.
      out = out.replace(/[ \t]+$/, '');
      cursor = p;
    } else if (beforeBlank) {
      // Comment at the start of a line followed by content: keep the indentation.
      cursor = q;
    } else if ((r.mode ?? mode) === 'markup') {
      cursor = HWS.test(out.at(-1) ?? '') ? q : r.end;
    } else if (multiline) {
      // Keep a line break (ASI) with the indentation of the comment's last line.
      const comment = text.slice(r.start, r.end);
      const indent = /^[ \t]*/.exec(comment.slice(comment.lastIndexOf('\n') + 1))[0];
      out = out.replace(/[ \t]+$/, '') + nl + indent;
      cursor = q;
    } else {
      const prevWs = HWS.test(out.at(-1) ?? '');
      const nextCh = text[q] ?? '';
      if ('([{'.includes(out.at(-1) ?? '_')) {
        cursor = q;
      } else if (nextCh && ')]},;'.includes(nextCh)) {
        out = out.replace(/[ \t]+$/, '');
        cursor = q;
      } else if (prevWs || q > r.end) {
        cursor = prevWs ? q : r.end; // keep exactly one side's whitespace
      } else {
        const prev = out.at(-1) ?? '';
        if (prev && !'([{'.includes(prev)) out += ' ';
        cursor = r.end;
      }
    }
  }
  return out + text.slice(cursor);
}

/**
 * Safety net shared by all languages: the result must be exactly the original
 * without the comments, except for whitespace differences.
 */
export function assertOnlyRemoved(original, ranges, result) {
  let expected = '';
  let c = 0;
  for (const r of ranges) {
    expected += original.slice(c, r.start);
    c = Math.max(c, r.end);
  }
  expected += original.slice(c);
  if (expected.replace(/\s+/g, '') !== result.replace(/\s+/g, '')) {
    throw new Error('verification failed: the result does not match the original without comments');
  }
}

export function eraseRanges(text, ranges, mode) {
  if (ranges.length === 0) return text;
  const result = removeRanges(text, ranges, mode);
  assertOnlyRemoved(text, ranges, result);
  return result;
}
