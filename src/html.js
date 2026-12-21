// HTML templates: template engine comments, HTML comments (<!-- -->) and
// JS/CSS comments inside <script> and <style>.
//
// Thymeleaf has "special" comments that are not plain comments:
//  - <!--/*/ ... /*/-->  prototype-only block: Thymeleaf UNCOMMENTS it -> kept.
//  - <!--/* ... */-->    parser-level comment: Thymeleaf removes the whole block,
//                        including <!--/*--> content <!--*/--> -> removed entirely.
//  - /*[[...]]*/, /*[+ ... +]*/... in <script>/<style>: they are expressions -> kept.
// In templates that are not Thymeleaf, comments with those shapes are kept as
// a precaution.
//
// When the template engine is unknown, any comment containing something that
// looks like a template tag ({{ }}, {% %}, <% %>) is kept: the engine might
// process it (e.g. Mustache runs {{#section}} even inside <!-- -->).
//
// Verifications:
//  - Template tags that are not comments do not change.
//  - The DOM tree (parse5, the standard HTML parser) is identical before and
//    after, ignoring comment nodes and whitespace differences.
//  - <script>/<style> contents are verified with the JS/CSS verifiers.

import { parse, parseFragment } from 'parse5';
import { eraseRanges } from './remove.js';
import { scanTemplateTags } from './templates.js';
import { stripJs } from './js.js';
import { stripCss } from './css.js';

const RAW_TEXT = new Set([
  'script', 'style', 'textarea', 'title', 'xmp', 'iframe',
  'noembed', 'noframes', 'noscript', 'plaintext',
]);
const JS_TYPES = new Set([
  '', 'module', 'text/javascript', 'application/javascript',
  'text/ecmascript', 'application/ecmascript', 'text/jsx', 'text/babel',
]);

/**
 * Walks through the HTML treating template tags as opaque blocks.
 * Returns the HTML comments and the raw text elements (script, style...).
 */
export function scanHtml(text, tags, engine = null) {
  const comments = [];
  const raws = [];
  const n = text.length;
  let k = 0;
  const tagEndAt = (i) => {
    while (k < tags.length && tags[k].end <= i) k++;
    return k < tags.length && tags[k].start === i ? tags[k].end : -1;
  };
  const overlapsTag = (s, e) => tags.some((t) => t.start < e && t.end > s);

  let i = 0;
  while (i < n) {
    const t = tagEndAt(i);
    if (t !== -1) {
      i = t;
      continue;
    }
    if (text[i] !== '<') {
      i++;
      continue;
    }

    if (text.startsWith('<!--', i)) {
      let end;
      let thymeleaf = null;
      if (engine === 'thymeleaf' && text.startsWith('<!--/*/', i) && text.indexOf('/*/-->', i + 7) !== -1) {
        end = text.indexOf('/*/-->', i + 7) + 6;
        thymeleaf = 'prototype';
      } else if (engine === 'thymeleaf' && text.startsWith('<!--/*', i) && text.indexOf('*/-->', i + 6) !== -1) {
        end = text.indexOf('*/-->', i + 6) + 5;
        thymeleaf = 'parser';
      } else if (text[i + 4] === '>') end = i + 5;
      else if (text.startsWith('->', i + 4)) end = i + 6;
      else {
        const re = /--!?>/g;
        re.lastIndex = i + 4;
        const m = re.exec(text);
        if (!m) throw new Error('unterminated HTML comment');
        end = m.index + m[0].length;
      }
      const looksThymeleaf = engine !== 'thymeleaf' && /^<!--\/\*|\*\/-->$/.test(text.slice(i, end));
      comments.push({ start: i, end, hasTemplateTags: overlapsTag(i, end), thymeleaf, looksThymeleaf });
      i = end;
      continue;
    }

    if (/[A-Za-z]/.test(text[i + 1] ?? '')) {
      let j = i + 1;
      while (j < n && !/[\s/>]/.test(text[j])) j++;
      const name = text.slice(i + 1, j).toLowerCase();
      const attrsStart = j;
      while (j < n) {
        const te = tagEndAt(j);
        if (te !== -1) {
          j = te;
          continue;
        }
        const c = text[j];
        if (c === '>') break;
        j++;
        if (c === '=') {
          while (j < n && /\s/.test(text[j])) j++;
          const q = text[j];
          if (q === '"' || q === "'") {
            j++;
            while (j < n && text[j] !== q) {
              const te2 = tagEndAt(j);
              j = te2 !== -1 ? te2 : j + 1;
            }
            j++;
          }
        }
      }
      if (j >= n) break;
      const attrs = text.slice(attrsStart, j);
      i = j + 1;
      if (RAW_TEXT.has(name)) {
        const re = new RegExp(`</${name}[\\s/>]`, 'ig');
        re.lastIndex = i;
        const m = re.exec(text);
        const close = m ? m.index : n;
        raws.push({ name, attrs, start: i, end: close, hasTemplateTags: overlapsTag(i, close) });
        i = close;
      }
      continue;
    }

    if (text[i + 1] === '/' || text[i + 1] === '!' || text[i + 1] === '?') {
      let j = i + 2;
      while (j < n && text[j] !== '>') {
        const te = tagEndAt(j);
        j = te !== -1 ? te : j + 1;
      }
      i = j + 1;
      continue;
    }
    i++;
  }
  return { comments, raws };
}

function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3]).trim().toLowerCase() : null;
}

// ---------- verification with parse5 ----------

// What Thymeleaf sees: parser-level comments <!--/* ... */--> disappear with their content.
const THYMELEAF_PARSER_COMMENT = /<!--\/\*(?!\/)[\s\S]*?\*\/-->/g;

function domSignature(html, engine) {
  if (engine === 'thymeleaf') html = html.replace(THYMELEAF_PARSER_COMMENT, '');
  const isDocument = /<!doctype|<html[\s>]/i.test(html);
  const root = isDocument ? parse(html) : parseFragment(html);
  return sig(root.childNodes);
}

function sig(nodes) {
  const parts = [];
  let txt = null;
  const flush = () => {
    if (txt !== null) parts.push(`T:${txt.replace(/\s+/g, ' ')}`);
    txt = null;
  };
  for (const node of nodes) {
    if (node.nodeName === '#comment') continue;
    if (node.nodeName === '#text') {
      txt = (txt ?? '') + node.value;
      continue;
    }
    flush();
    if (node.nodeName === '#documentType') {
      parts.push(`D:${node.name}`);
      continue;
    }
    const attrs = node.attrs.map((a) => `${a.prefix ?? ''}:${a.name}=${a.value}`).join('\u0001');
    const children = node.content ? node.content.childNodes : node.childNodes;
    parts.push(`E:${node.namespaceURI}:${node.tagName}[${attrs}](${sig(children)})`);
  }
  flush();
  return parts.join('\u0002');
}

const looksLikeTemplate = (text) => /\{\{|\{%|<%/.test(text);

const tagTexts = (text, engine) =>
  scanTemplateTags(text, engine).filter((t) => !t.comment).map((t) => text.slice(t.start, t.end)).join('\u0000');

// ---------- whole process ----------

/**
 * @param {string} text
 * @param {string|null} engine  mustache | handlebars | ejs | nunjucks | thymeleaf | null (plain HTML)
 * @returns {{ code: string, count: number, warnings: string[] }}
 */
export function stripHtml(text, engine) {
  const warnings = [];
  let count = 0;
  let cur = text;
  const tagsBefore = tagTexts(text, engine);

  // 1) Template engine comments ({{! }}, <%# %>, {# #}...)
  const templateComments = scanTemplateTags(cur, engine).filter((t) => t.comment);
  if (templateComments.length) {
    cur = eraseRanges(cur, templateComments, 'markup');
    count += templateComments.length;
    if (scanTemplateTags(cur, engine).some((t) => t.comment)) {
      throw new Error('verification failed: template comments remain');
    }
  }

  // 2) HTML comments <!-- -->
  const tags = scanTemplateTags(cur, engine).filter((t) => !t.comment);
  const { comments } = scanHtml(cur, tags, engine);
  for (const c of comments) c.looksTemplate = !engine && looksLikeTemplate(cur.slice(c.start, c.end));
  const removable = comments.filter(
    (c) => !c.hasTemplateTags && c.thymeleaf !== 'prototype' && !c.looksThymeleaf && !c.looksTemplate,
  );
  const withTags = comments.filter((c) => c.hasTemplateTags).length;
  const looksTemplate = comments.filter((c) => c.looksTemplate && !c.looksThymeleaf).length;
  const looksThymeleaf = comments.filter((c) => c.looksThymeleaf && !c.hasTemplateTags).length;
  if (withTags) {
    warnings.push(`${withTags} HTML comment(s) kept because they contain template tags`);
  }
  if (looksThymeleaf) {
    warnings.push(`${looksThymeleaf} comment(s) shaped like Thymeleaf comments (<!--/* */-->) kept: Thymeleaf was not detected in the project`);
  }
  if (looksTemplate) {
    warnings.push(`${looksTemplate} HTML comment(s) containing template-like syntax ({{ }}, {% %}, <% %>) kept: no template engine was detected for this file`);
  }
  if (removable.length) {
    const next = eraseRanges(cur, removable, 'markup');
    if (domSignature(next, engine) !== domSignature(cur, engine)) {
      throw new Error('verification failed: removing the HTML comments would change the DOM');
    }
    cur = next;
    count += removable.length;
  }

  // 3) JS/CSS comments inside <script> and <style>
  const tags3 = scanTemplateTags(cur, engine).filter((t) => !t.comment);
  const { raws } = scanHtml(cur, tags3, engine);
  // In Thymeleaf, /*[[...]]*/, /*[(...)]*/, /*[+...+]*/, /*[-...-]*/ and /*[# ...]*/ are code.
  // With an unknown engine, comments that look like template tags are kept.
  const keep =
    engine === 'thymeleaf' ? (c) => c.startsWith('/*[') : engine ? undefined : (c) => looksLikeTemplate(c);
  for (const raw of raws.reverse()) {
    let kind = null;
    if (raw.name === 'script' && JS_TYPES.has(attr(raw.attrs, 'type') ?? '')) kind = 'js';
    if (raw.name === 'style' && ['', 'text/css'].includes(attr(raw.attrs, 'type') ?? '')) kind = 'css';
    if (!kind) continue;
    const content = cur.slice(raw.start, raw.end);
    if (!/\/[*/]/.test(content)) continue;
    const where = `<${raw.name}> on line ${cur.slice(0, raw.start).split('\n').length}`;
    if (raw.hasTemplateTags) {
      warnings.push(`${where}: contains template tags, its comments are left untouched`);
      continue;
    }
    try {
      const r = kind === 'js' ? stripJs(content, '.js', { keep }) : stripCss(content, { keep });
      cur = cur.slice(0, raw.start) + r.code + cur.slice(raw.end);
      count += r.count;
    } catch (e) {
      warnings.push(`${where}: not modified (${e.message})`);
    }
  }

  if (tagTexts(cur, engine) !== tagsBefore) {
    throw new Error('verification failed: template tags would change');
  }
  return { code: cur, count, warnings };
}
