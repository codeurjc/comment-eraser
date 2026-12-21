import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const CLI = path.join(import.meta.dirname, '..', 'bin', 'cli.js');
const FIXTURE = path.join(import.meta.dirname, 'fixture-app');
const FULLSTACK = path.join(import.meta.dirname, 'fixture-fullstack');

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'comment-eraser-'));
const run = (cwd, ...args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
const read = (dir, f) => fs.readFileSync(path.join(dir, f), 'utf8');
const git = (cwd, ...args) =>
  spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, encoding: 'utf8' });

function copyFixture() {
  const dir = tempDir();
  fs.cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}

function fullstackRepo() {
  const dir = tempDir();
  fs.cpSync(FULLSTACK, dir, { recursive: true });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'initial');
  return dir;
}

test('--dry-run modifies nothing', () => {
  const dir = copyFixture();
  const r = run(dir, '--dry-run');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(read(dir, 'app.js'), read(FIXTURE, 'app.js'));
  assert.match(r.stdout, /would be modified/);
});

test('removes comments in place and is idempotent', () => {
  const dir = copyFixture();
  const r = run(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);

  const app = read(dir, 'app.js');
  assert.doesNotMatch(app, /\/\/ web framework|\/\*/);
  assert.match(app, /http:\/\/localhost:\$\{port\} \/\/ ok/); // inside a template literal

  const routes = read(dir, 'routes/index.js');
  assert.match(routes, /'Text with \/\* not a comment \*\/ inside'/);
  assert.match(routes, /return\n\s*res\.send/); // ASI preserved

  const css = read(dir, 'public/css/style.css');
  assert.doesNotMatch(css, /Main styles|typeface|margin/);
  assert.match(css, /"\/\* not a comment \*\/"/);

  const view = read(dir, 'views/index.html');
  assert.doesNotMatch(view, /Stylesheet|\{\{!|Commented-out block|Inline script/);
  assert.match(view, /<!-- \{\{#user\}\} -->/);
  assert.match(view, /<title>Blog <!-- not a comment --><\/title>/);

  assert.equal(read(dir, 'public/js/vendor.min.js'), read(FIXTURE, 'public/js/vendor.min.js'));

  // the resulting JS is syntactically valid
  for (const f of ['app.js', 'routes/index.js', 'public/js/app.js']) {
    const check = spawnSync(process.execPath, ['--check', path.join(dir, f)], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
  }

  const again = run(dir);
  assert.match(again.stdout, /0 modified/);
});

test('refuses to run outside the root of a project', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'a.js'), '// c\nx();\n');
  const r = run(dir);
  assert.equal(r.status, 2);
  assert.equal(read(dir, 'a.js'), '// c\nx();\n');
  assert.equal(run(dir, '--force').status, 0);
  assert.equal(read(dir, 'a.js'), 'x();\n');
});

test('Spring + React monorepo: Thymeleaf is detected only in the backend', () => {
  const dir = fullstackRepo();
  const r = run(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /templates\/index\.html \(thymeleaf/);
  assert.match(r.stdout, /frontend\/index\.html \(1 comment\)/);
  const view = read(dir, 'backend/src/main/resources/templates/index.html');
  assert.match(view, /<!--\/\*\/ <p th:text/);
  assert.doesNotMatch(view, /static prototype/);
});

test('Java code still compiles and behaves the same', { skip: spawnSync('javac', ['-version']).status !== 0 }, () => {
  const dir = fullstackRepo();
  const src = path.join(dir, 'backend/src/main/java/es/urjc/demo');
  const javaRun = (out) => {
    const sources = fs.readdirSync(src).map((f) => path.join(src, f));
    assert.equal(spawnSync('javac', ['-d', out, ...sources]).status, 0);
    return spawnSync('java', ['-cp', out, 'es.urjc.demo.Main'], { encoding: 'utf8' }).stdout;
  };
  const before = javaRun(path.join(dir, 'out-before'));
  assert.equal(run(dir).status, 0);
  assert.doesNotMatch(fs.readFileSync(path.join(src, 'Main.java'), 'utf8'), /prints|data|ten/);
  assert.equal(javaRun(path.join(dir, 'out-after')), before);
});

test('--commit makes a single commit with the modified files', () => {
  const dir = fullstackRepo();
  const r = spawnSync(process.execPath, [CLI, '--commit', '-m', 'No comments'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@e.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@e.com' },
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(git(dir, 'log', '-1', '--format=%s').stdout.trim(), 'No comments');
  assert.equal(git(dir, 'status', '--porcelain').stdout, '');
  assert.match(git(dir, 'show', '--stat', 'HEAD').stdout, /13 files changed/);
});

test('--commit refuses to run when there are uncommitted changes', () => {
  const dir = fullstackRepo();
  fs.appendFileSync(path.join(dir, 'frontend/vite.config.js'), '// pending\n');
  const r = run(dir, '--commit');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /uncommitted changes/);
  assert.match(read(dir, 'frontend/src/App.jsx'), /Main component/); // nothing was touched
});

const SPRING_MUSTACHE = path.join(import.meta.dirname, 'fixture-spring-mustache');

test('Spring + Mustache with .html templates (and a commented-out Thymeleaf dependency)', () => {
  const dir = tempDir();
  fs.cpSync(SPRING_MUSTACHE, dir, { recursive: true });
  const preview = run(dir, '--dry-run');
  const r = run(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const out of [preview.stdout, r.stdout]) {
    assert.match(out, /templates\/index\.html \(mustache,/);
    assert.match(out, /templates\/header\.html \(mustache,/);
    assert.doesNotMatch(out, /several template engines/);
  }
  const view = read(dir, 'src/main/resources/templates/index.html');
  assert.doesNotMatch(view, /\{\{!|Stylesheet|Logged in -->|One item per post|Commented-out block/);
  assert.match(view, /<!-- \{\{#user\}\} -->/); // Mustache still runs this section
  assert.match(view, /<!-- \{\{\/user\}\} -->/);
  assert.match(view, /const count = \{\{count\}\};/);
  assert.doesNotMatch(read(dir, 'src/main/resources/templates/header.html'), /\{\{!|Site title/);
});

test('Gradle: commented-out dependencies do not count when detecting the template engine', () => {
  const dir = tempDir();
  fs.writeFileSync(
    path.join(dir, 'build.gradle'),
    [
      "repositories { maven { url 'https://repo.example.com/thymeleaf-mirror' } }",
      'dependencies {',
      "  implementation 'org.springframework.boot:spring-boot-starter-mustache' // templates",
      "  // implementation 'org.springframework.boot:spring-boot-starter-thymeleaf'",
      "  /* implementation 'org.thymeleaf:thymeleaf' */",
      '}',
      '',
    ].join('\n'),
  );
  fs.mkdirSync(path.join(dir, 'src/main/resources/templates'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/main/resources/templates/index.html'), '{{! c }}\n<p>{{x}}</p>\n');
  const r = run(dir, '--dry-run');
  assert.match(r.stdout, /index\.html \(mustache, 1 comment\)/);
});
