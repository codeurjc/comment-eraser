// Tags of the template engines commonly used with Express.
// Returns all tags ({start, end, comment}) in order. Comment tags are removed;
// the rest are treated as opaque blocks when analysing the HTML (so that, e.g.,
// the ">" in "<%= a > b %>" is not mistaken for HTML).

export const ENGINES = ['mustache', 'handlebars', 'ejs', 'nunjucks', 'thymeleaf'];

function closeAt(text, from, closer, opener) {
  const e = text.indexOf(closer, from);
  if (e === -1) throw new Error(`unterminated template tag "${opener}"`);
  return e + closer.length;
}

/** Finds `closer` outside strings ("..." and '...'). */
function closeQuoted(text, from, closer, opener) {
  for (let k = from; k < text.length; k++) {
    const c = text[k];
    if (c === '"' || c === "'") {
      const e = text.indexOf(c, k + 1);
      if (e === -1) break;
      k = e;
    } else if (text.startsWith(closer, k)) {
      return k + closer.length;
    }
  }
  throw new Error(`unterminated template tag "${opener}"`);
}

// Mustache (mustache, mustache-express): {{! comment }}
function scanMustache(text) {
  const tags = [];
  let i = 0;
  while ((i = text.indexOf('{{', i)) !== -1) {
    let j = i + 2;
    if (text[j] === '{') {
      const end = closeAt(text, j + 1, '}}}', '{{{');
      tags.push({ start: i, end, comment: false });
      i = end;
      continue;
    }
    while (j < text.length && /\s/.test(text[j])) j++; // mustache.js accepts "{{ ! x }}"
    if (text[j] === '=') throw new Error('Mustache delimiter change ({{=...=}}): not supported');
    const end = closeAt(text, j, '}}', '{{');
    tags.push({ start: i, end, comment: text[j] === '!' });
    i = end;
  }
  return tags;
}

// Handlebars (hbs, express-handlebars): {{! comment }} and {{!-- comment --}}
function scanHandlebars(text) {
  const tags = [];
  let i = 0;
  while ((i = text.indexOf('{{', i)) !== -1) {
    if (text[i - 1] === '\\' && text[i - 2] !== '\\') {
      i += 2; // escaped \{{: literal text
      continue;
    }
    let end;
    let comment = false;
    if (text.startsWith('{{{{', i)) {
      // raw block: {{{{raw}}}} ... {{{{/raw}}}}
      const open = closeAt(text, i + 4, '}}}}', '{{{{');
      const close = text.indexOf('{{{{/', open);
      if (close === -1) throw new Error('unterminated Handlebars raw block');
      end = closeAt(text, close, '}}}}', '{{{{/');
    } else {
      let j = i + 2;
      if (text[j] === '~') j++;
      if (text.startsWith('!--', j)) {
        const re = /--~?\}\}/g;
        re.lastIndex = j + 3;
        const m = re.exec(text);
        if (!m) throw new Error('unterminated Handlebars comment "{{!--"');
        end = m.index + m[0].length;
        comment = true;
      } else if (text[j] === '!') {
        end = closeAt(text, j + 1, '}}', '{{!');
        comment = true;
      } else if (text[j] === '{') {
        end = closeQuoted(text, j + 1, '}}}', '{{{');
      } else {
        end = closeQuoted(text, j, '}}', '{{');
      }
    }
    tags.push({ start: i, end, comment });
    i = end;
  }
  return tags;
}

// EJS: <%# comment %>   (<%% is a literal "<%")
function scanEjs(text) {
  const tags = [];
  let i = 0;
  while ((i = text.indexOf('<%', i)) !== -1) {
    if (text[i + 2] === '%') {
      i += 3;
      continue;
    }
    const end = closeAt(text, i + 2, '%>', '<%');
    tags.push({ start: i, end, comment: text[i + 2] === '#' });
    i = end;
  }
  return tags;
}

// Nunjucks: {# comment #}
function scanNunjucks(text) {
  const tags = [];
  const re = /\{[{%#]/g;
  let m;
  while ((m = re.exec(text))) {
    const i = m.index;
    const kind = text[i + 1];
    let end;
    if (kind === '#') {
      end = closeAt(text, i + 2, '#}', '{#');
    } else if (kind === '{') {
      end = closeQuoted(text, i + 2, '}}', '{{');
    } else {
      end = closeQuoted(text, i + 2, '%}', '{%');
      const raw = /^\{%-?\s*(raw|verbatim)\s*-?%\}$/.exec(text.slice(i, end));
      if (raw) {
        const endRe = new RegExp(`\\{%-?\\s*end${raw[1]}\\s*-?%\\}`, 'g');
        endRe.lastIndex = end;
        const em = endRe.exec(text);
        if (!em) throw new Error(`unterminated {% ${raw[1]} %} block`);
        end = em.index + em[0].length;
      }
    }
    tags.push({ start: i, end, comment: kind === '#' });
    re.lastIndex = end;
  }
  return tags;
}

const SCANNERS = {
  mustache: scanMustache,
  handlebars: scanHandlebars,
  ejs: scanEjs,
  nunjucks: scanNunjucks,
};

export function scanTemplateTags(text, engine) {
  // Thymeleaf uses attributes (th:*) and inline expressions [[...]]: it has no tags of its own.
  if (!engine || engine === 'thymeleaf') return [];
  return SCANNERS[engine](text);
}
