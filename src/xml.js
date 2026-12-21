// XML comments (pom.xml, logback.xml...).
// They are located with a scanner that respects CDATA, processing
// instructions, DOCTYPE and attribute values. The result is verified with a
// strict XML parser (saxes): the event sequence (without comments) must be
// identical.

import { SaxesParser } from 'saxes';
import { eraseRanges } from './remove.js';

export function findXmlComments(xml) {
  const ranges = [];
  const n = xml.length;
  const skipTo = (from, closer) => {
    const e = xml.indexOf(closer, from);
    if (e === -1) throw new Error(`invalid XML: missing "${closer}"`);
    return e + closer.length;
  };
  let i = 0;
  while ((i = xml.indexOf('<', i)) !== -1) {
    if (xml.startsWith('<!--', i)) {
      const end = skipTo(i + 4, '-->');
      ranges.push({ start: i, end });
      i = end;
    } else if (xml.startsWith('<![CDATA[', i)) {
      i = skipTo(i + 9, ']]>');
    } else if (xml.startsWith('<?', i)) {
      i = skipTo(i + 2, '?>');
    } else {
      // tag or <!DOCTYPE ...[...]>: up to the ">" that is not inside quotes or brackets
      let depth = 0;
      let j = i + 1;
      for (; j < n; j++) {
        const c = xml[j];
        if (c === '"' || c === "'") j = skipTo(j + 1, c) - 1;
        else if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
      }
      i = j + 1;
    }
  }
  return ranges;
}

function xmlSignature(xml) {
  const events = [];
  let text = null;
  const flush = () => {
    if (text !== null && text.trim()) events.push(`T:${text.replace(/\s+/g, ' ')}`);
    text = null;
  };
  const parser = new SaxesParser();
  parser.on('text', (t) => (text = (text ?? '') + t));
  parser.on('opentag', (tag) => {
    flush();
    events.push(`O:${tag.name}${JSON.stringify(tag.attributes)}`);
  });
  parser.on('closetag', (tag) => {
    flush();
    events.push(`C:${tag.name}`);
  });
  parser.on('cdata', (c) => {
    flush();
    events.push(`D:${c}`);
  });
  parser.on('processinginstruction', (pi) => {
    flush();
    events.push(`P:${pi.target} ${pi.body}`);
  });
  parser.on('doctype', (d) => {
    flush();
    events.push(`!:${d}`);
  });
  parser.on('error', (e) => {
    throw new Error(`invalid XML: ${e.message}`);
  });
  parser.write(xml).close();
  flush();
  return events.join('\u0000');
}

/**
 * @returns {{ code: string, count: number }}
 */
export function stripXml(xml) {
  const ranges = findXmlComments(xml);
  if (ranges.length === 0) return { code: xml, count: 0 };
  const before = xmlSignature(xml);
  const result = eraseRanges(xml, ranges, 'markup');
  if (xmlSignature(result) !== before || findXmlComments(result).length) {
    throw new Error('verification failed: removing the comments would change the XML');
  }
  return { code: result, count: ranges.length };
}
