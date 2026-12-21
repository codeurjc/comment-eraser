import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripJs } from '../src/js.js';
import { stripCss } from '../src/css.js';
import { stripHtml } from '../src/html.js';
import { stripJava } from '../src/java.js';
import { stripProperties } from '../src/properties.js';
import { stripYaml } from '../src/yaml.js';
import { stripXml } from '../src/xml.js';

test('JS: removes comments without touching strings, regexes or template literals', () => {
  const src = [
    '#!/usr/bin/env node',
    '/**',
    ' * Header',
    ' */',
    "'use strict'; // directive",
    'const url = "http://example.com/*no*/"; // url',
    'const re = /\\/\\/[^/]*\\/*/g; /* regex */',
    'const tpl = `a // b /* c */ ${ /* yes */ 1 }`;',
    'call(/* a */ 1, /* b */ 2);',
    'let y = 1 /* end */ ;',
    '',
  ].join('\n');
  const { code, count } = stripJs(src);
  assert.equal(count, 8);
  assert.equal(
    code,
    [
      '#!/usr/bin/env node',
      "'use strict';",
      'const url = "http://example.com/*no*/";',
      'const re = /\\/\\/[^/]*\\/*/g;',
      'const tpl = `a // b /* c */ ${ 1 }`;',
      'call(1, 2);',
      'let y = 1;',
      '',
    ].join('\n'),
  );
});

test('JS: a multi-line comment in the middle of code keeps the line break (ASI)', () => {
  const src = 'function f() {\n  return /*\n  */ 42;\n}\n';
  const { code } = stripJs(src);
  assert.equal(code, 'function f() {\n  return\n  42;\n}\n');
});

test('JS: TypeScript and JSX', () => {
  assert.equal(stripJs('interface A { x: number } // t\n', '.ts').code, 'interface A { x: number }\n');
  assert.equal(stripJs('const e = <div>{/* c */}</div>;\n', '.jsx').code, 'const e = <div></div>;\n');
});

test('JS: a file that does not parse is left untouched', () => {
  assert.throws(() => stripJs('const a = 1 /* unterminated'), /cannot be parsed/);
});

test('CSS: respects strings and unquoted url()', () => {
  const src = [
    '/* header */',
    '@import url(//fonts.example.com/css); /* font */',
    'a {',
    '  /* color */',
    '  color: red /* red */;',
    '  background: url(data:x/*y*/z);',
    '  content: "/* no */";',
    '  margin: 0 /* x */ auto;',
    '}',
    '',
  ].join('\n');
  const { code, count } = stripCss(src);
  assert.equal(count, 5);
  assert.equal(
    code,
    [
      '@import url(//fonts.example.com/css);',
      'a {',
      '  color: red;',
      '  background: url(data:x/*y*/z);',
      '  content: "/* no */";',
      '  margin: 0 auto;',
      '}',
      '',
    ].join('\n'),
  );
});

test('CSS: if removing a comment would change the meaning, the file is left untouched', () => {
  assert.throws(() => stripCss('div/**/p { color: red }'), /verification failed/);
});

test('HTML + Mustache', () => {
  const src = [
    '<!DOCTYPE html>',
    '<html><head>',
    '  <!-- styles -->',
    '  <title>Blog <!-- text --></title>',
    '</head><body>',
    '  {{! comment }}',
    '  <p title="<!-- no -->">Hello {{name}} <!-- x --> bye</p>',
    '  <!-- {{#user}} -->',
    '  <p>{{user}}</p>',
    '  <!-- {{/user}} -->',
    '  <textarea><!-- literal --></textarea>',
    '  <script>',
    '    // js',
    '    const a = "<!-- x -->"; /* c */',
    '  </script>',
    '  <style>p { color: red; } /* c */</style>',
    '  <script>var n = {{n}}; // template</script>',
    '</body></html>',
    '',
  ].join('\n');
  const { code, warnings } = stripHtml(src, 'mustache');
  assert.equal(
    code,
    [
      '<!DOCTYPE html>',
      '<html><head>',
      '  <title>Blog <!-- text --></title>',
      '</head><body>',
      '  <p title="<!-- no -->">Hello {{name}} bye</p>',
      '  <!-- {{#user}} -->',
      '  <p>{{user}}</p>',
      '  <!-- {{/user}} -->',
      '  <textarea><!-- literal --></textarea>',
      '  <script>',
      '    const a = "<!-- x -->";',
      '  </script>',
      '  <style>p { color: red; }</style>',
      '  <script>var n = {{n}}; // template</script>',
      '</body></html>',
      '',
    ].join('\n'),
  );
  assert.equal(warnings.length, 2);
});

test('Handlebars', () => {
  const src = '{{!-- with }} inside --}}\n<p>{{x}}</p> {{! c }}\n\\{{! escaped}}\n{{{{raw}}}}{{! no }}{{{{/raw}}}}\n';
  assert.equal(stripHtml(src, 'handlebars').code, '<p>{{x}}</p>\n\\{{! escaped}}\n{{{{raw}}}}{{! no }}{{{{/raw}}}}\n');
});

test('EJS', () => {
  const src = '<%# comment %>\n<a href="<%= url("x") %>">l</a> <!-- h -->\n<% if (a > b) { %><p>m</p><% } %>\n<%% literal %>\n';
  assert.equal(stripHtml(src, 'ejs').code, '<a href="<%= url("x") %>">l</a>\n<% if (a > b) { %><p>m</p><% } %>\n<%% literal %>\n');
});

test('Nunjucks', () => {
  const src = '{# comment #}\n{% raw %}{# no #}{% endraw %}\n<p>{{ name }}</p>\n';
  assert.equal(stripHtml(src, 'nunjucks').code, '{% raw %}{# no #}{% endraw %}\n<p>{{ name }}</p>\n');
});

test('HTML without a template engine: {{! }} is text and is kept', () => {
  const src = '<p>{{! text }}</p><!-- c -->\n';
  assert.equal(stripHtml(src, null).code, '<p>{{! text }}</p>\n');
});

test('React: {/* */} is removed entirely unless it would change what is rendered', () => {
  const src = [
    '<div>',
    '  {/* header */}',
    '  <h1>{n /* count */}</h1>',
    '  <p>',
    '    There are',
    '    {/* separates two texts: "There are" and "posts" are rendered together */}',
    '    posts',
    '  </p>',
    '</div>;',
    '',
  ].join('\n');
  assert.equal(
    stripJs(src, '.jsx').code,
    ['<div>', '  <h1>{n}</h1>', '  <p>', '    There are', '    {}', '    posts', '  </p>', '</div>;', ''].join('\n'),
  );
});

test('Java: respects strings, char literals and text blocks', () => {
  const src = [
    'package a; // package',
    '/** Javadoc */',
    'class A {',
    '  String u = "http://x/*y*/"; // url',
    '  char q = \'"\'; /* quote */',
    '  String sql = """',
    '      -- // no',
    '      /* no */',
    '      """;',
    '  int x = 10 /* a */ - /* b */ -2;',
    '}',
    '',
  ].join('\n');
  assert.equal(
    stripJava(src).code,
    [
      'package a;',
      'class A {',
      '  String u = "http://x/*y*/";',
      '  char q = \'"\';',
      '  String sql = """',
      '      -- // no',
      '      /* no */',
      '      """;',
      '  int x = 10 - -2;',
      '}',
      '',
    ].join('\n'),
  );
});

test('Java: files with dangerous unicode escapes are left untouched', () => {
  assert.throws(() => stripJava('class A { // \\u000a int x; \n}'), /unicode escapes/);
});

test('.properties: # and ! comments, without confusing values or continuations', () => {
  const src = '# c\na=1 # part of the value\n  ! c2\nb=x,\\\n  # continuation\nc=2\n';
  assert.equal(stripProperties(src).code, 'a=1 # part of the value\nb=x,\\\n  # continuation\nc=2\n');
});

test('YAML: respects strings and literal blocks', () => {
  const src = '# c\na: 1 # c2\nb: "x # no"\nc: |\n  # no\nd: e#f\n';
  assert.equal(stripYaml(src).code, 'a: 1\nb: "x # no"\nc: |\n  # no\nd: e#f\n');
});

test('XML: respects CDATA and attributes', () => {
  const src = '<?xml version="1.0"?>\n<!-- c -->\n<a x="-- y -->">\n  <!-- c2 -->\n  <b><![CDATA[<!-- no -->]]></b> <!-- c3 -->\n</a>\n';
  assert.equal(stripXml(src).code, '<?xml version="1.0"?>\n<a x="-- y -->">\n  <b><![CDATA[<!-- no -->]]></b>\n</a>\n');
});

test('Thymeleaf: special comments', () => {
  const src = [
    '<body>',
    '  <!--/* parser-level comment */-->',
    '  <!--/*-->',
    '    <p>prototype only</p>',
    '  <!--*/-->',
    '  <!--/*/ <p th:text="${x}">uncommented</p> /*/-->',
    '  <script th:inline="javascript">',
    '    // c',
    '    const n = /*[[${n}]]*/ 0; /* c */',
    '  </script>',
    '</body>',
    '',
  ].join('\n');
  assert.equal(
    stripHtml(src, 'thymeleaf').code,
    [
      '<body>',
      '  <!--/*/ <p th:text="${x}">uncommented</p> /*/-->',
      '  <script th:inline="javascript">',
      '    const n = /*[[${n}]]*/ 0;',
      '  </script>',
      '</body>',
      '',
    ].join('\n'),
  );
});

test('HTML without Thymeleaf: Thymeleaf-shaped comments are kept', () => {
  const src = '<!--/*-->\n<p>visible</p>\n<!--*/-->\n';
  const r = stripHtml(src, null);
  assert.equal(r.code, src);
  assert.equal(r.warnings.length, 1);
});

test('HTML with an unknown engine: comments that look like template tags are kept', () => {
  const src = '<!-- {{#user}} -->\n<p>{{user}}</p>\n<!-- {{/user}} -->\n<!-- plain -->\n<script>\n  // {{#x}}\n  f(); // c\n</script>\n';
  const r = stripHtml(src, null);
  assert.equal(r.code, '<!-- {{#user}} -->\n<p>{{user}}</p>\n<!-- {{/user}} -->\n<script>\n  // {{#x}}\n  f();\n</script>\n');
  assert.match(r.warnings.join(), /template-like syntax/);
});
