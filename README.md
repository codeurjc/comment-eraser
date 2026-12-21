# comment-eraser

Removes **all comments** from an application —Node/Express, Java/Spring, React
or a monorepo combining them— **rewriting the files in place**. The application
is still built and started with the usual commands (`npm start`,
`mvn spring-boot:run`, `npm run dev`...).

Run it from the root of the application:

```bash
npx github:codeurjc/comment-eraser
```

> It is installed from this GitHub repository, not from the npm registry: the
> name `comment-eraser` on npm belongs to a different, unrelated package, so
> `npx comment-eraser` (without `github:`) would run that other package.
> To pin a specific version: `npx github:codeurjc/comment-eraser#v1.0.0`.

See what would change without touching anything:

```bash
npx github:codeurjc/comment-eraser --dry-run
```

Remove the comments and commit the result:

```bash
npx github:codeurjc/comment-eraser --commit
npx github:codeurjc/comment-eraser -m "Version without comments"
```

## What it removes

| Files | Comments |
| --- | --- |
| `.js .mjs .cjs .jsx .ts .mts .cts .tsx` | `// ...`, `/* ... */` and, in JSX, `{/* ... */}` |
| `.java` | `// ...`, `/* ... */`, Javadoc |
| `.css` | `/* ... */` |
| `.html .htm .mustache .hbs .handlebars .ejs .njk` | `<!-- ... -->`, template engine comments (`{{! }}`, `{{!-- --}}`, `<%# %>`, `{# #}`, Thymeleaf `<!--/* */-->`) and JS/CSS comments inside `<script>` and `<style>` |
| `.properties` | `# ...` and `! ...` lines |
| `.yml .yaml` | `# ...` |
| `.xml` (e.g. `pom.xml`) | `<!-- ... -->` |

The template engine of `.html` files is inferred from the `package.json`,
`pom.xml` and `build.gradle` files found between each file and the root
(Thymeleaf, Mustache, Handlebars, EJS, Nunjucks). So, in a monorepo with a
Spring `backend/` and a React `frontend/`, the backend templates are handled as
Thymeleaf and the frontend `index.html` as plain HTML. A Spring project using
`spring-boot-starter-mustache` with `.html` templates
(`spring.mustache.suffix=.html`) is handled as Mustache. Only active
dependencies count: commented-out ones (e.g. an old Thymeleaf dependency in
`pom.xml`) are ignored.

Ignored: `.git`, `node_modules`, `target`, `build`, `dist`, `.gradle`, `.next`,
`coverage`, everything excluded by `.gitignore`, and minified libraries
(`*.min.js`, `*.min.css`).

## Why it is safe

Every file is verified before being written. **If any check fails, that file is
left untouched** and a warning is shown.

- **JS/TS/JSX**: comments are located with a real parser (`@babel/parser`), so
  strings, template literals and regexes are never mistaken for comments. The
  **AST of the result must be identical** to the original one. For instance,
  `return /*⏎*/ x` keeps the line break so that automatic semicolon insertion
  does not change the behaviour.
- **React**: `{/* ... */}` is removed entirely only if the element's children
  stay the same according to JSX whitespace rules. Otherwise (e.g. between two
  lines of text, which React joins without a space) `{}` is left.
- **Java**: the `java-parser` lexer/parser is used; the **token sequence of the
  result must be identical**. Strings, char literals and text blocks (`"""`)
  are respected. Files with unicode escapes that could invisibly open or close
  comments (`\u000a`, `\u002f`...) are left untouched.
- **CSS**: same token sequence with the PostCSS tokenizer.
- **HTML**: **same DOM tree** with `parse5` (the standard-compliant HTML
  parser), ignoring comments and whitespace. `<!-- -->` inside attributes,
  `<textarea>`, `<title>`, etc. is not touched.
- **Templates**: tags that are not comments must stay exactly the same. An HTML
  comment containing tags (`<!-- {{#user}} -->`) **is kept**, because the
  engine still processes them and removing it would change the logic. If the
  engine of a file cannot be determined, any comment containing something that
  looks like a template tag (`{{ }}`, `{% %}`, `<% %>`) is kept as well.
- **Thymeleaf**:
  - `<!--/*/ ... /*/-->` (a block Thymeleaf *uncomments*) **is kept**.
  - `<!--/*--> ... <!--*/-->` is removed **entirely**, just like Thymeleaf does.
  - `/*[[${...}]]*/`, `/*[+ ... +]*/`... inside `<script>`/`<style>` are
    expressions and **are kept**.
  - If the project does not use Thymeleaf, comments with those shapes are left
    as they are, as a precaution.
- **.properties**: the same properties before and after (honouring continuation
  lines ending in `\`; `key=value # x` is not a comment).
- **YAML**: the same data when loaded (a `#` inside a string or a `|` block is
  not a comment).
- **XML**: the same events with a strict XML parser (`saxes`).
- **Always**: the result must be the original minus the comments, except for
  whitespace.

## The `--commit` option

When finished, it stages the modified files and makes **one commit** with them
(default message: `Remove comments`, or the one given with `-m`).

So that this commit contains **only** the comment removal, before starting it
requires that nothing is staged (`git add`) and that there are no uncommitted
changes in the project; otherwise nothing is touched. New files not yet tracked
by git are processed but not added to the commit. If the commit fails (e.g.
because of a hook), the files remain modified and the error is reported.

## Options

```text
comment-eraser [directory] [options]

  -n, --dry-run        show what would change, without modifying anything
  -c, --commit         when finished, commit the modified files to git
  -m, --message <msg>  commit message (implies --commit)
  -f, --force          run even if the directory does not look like a project root
  -h, --help           show the help
  -v, --version        show the version
```

As a safety measure, if neither the directory nor its direct subdirectories
contain a `package.json`, `pom.xml` or `build.gradle`, `--force` is required.

Exit code: `0` if everything went well, `1` if some file was left untouched for
safety or the commit failed, `2` on a usage error (or if `--commit` could not be
used).

## Limitations

- Kotlin, Groovy/Gradle (`build.gradle`), JSP, FreeMarker, Pug, SCSS, Less and
  JSON with comments (`tsconfig.json`) are not supported: those files are not
  touched.
- JS comments inside template code tags (`<% // ... %>`) or inside `<script>`
  blocks containing template expressions (`{{...}}`, `[[${...}]]`) are not
  removed: a warning is shown and they are left as they are.
- Mustache templates with custom delimiters (`{{=<% %>=}}`) are left untouched.

Requires Node.js 20.19 or later.

## Development

```bash
npm install
npm test
```

- `test/fixture-app`: an Express + Mustache application full of comments and
  tricky cases.
- `test/fixture-spring-mustache`: a Spring Boot application using Mustache with
  `.html` templates.
- `test/fixture-fullstack`: a monorepo with a Spring Boot + Thymeleaf backend
  and a React frontend. If `javac` is available, the tests compile and run the
  Java code before and after to check that it behaves the same.

## License

[MIT](LICENSE) © CodeURJC
