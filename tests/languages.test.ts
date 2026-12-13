import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  LANGUAGES,
  languageById,
  languageForPath,
  languagePrompt,
  languageTable,
} from '../src/languages/registry.js';
import {buildRepoMap, languageSummary} from '../src/context/repoMap.js';
import {plannerUserPrompt, SYSTEM_PROMPTS} from '../src/agents/prompts.js';

/**
 * The languages.
 *
 * The user asked for more than one stack: Rust, JavaScript, CSS, SCSS, MDX
 * and the rest. The registry says which language fits which job, so a website
 * does not become a Python script and a fast CLI does not become JavaScript.
 */

test('the registry knows the languages the user asked for', () => {
  const ids = LANGUAGES.map((language) => language.id);
  for (const wanted of ['typescript', 'javascript', 'rust', 'html', 'css', 'scss', 'mdx']) {
    assert.ok(ids.includes(wanted), `${wanted} is missing`);
  }
});

test('every language has a rule and a use', () => {
  for (const language of LANGUAGES) {
    assert.ok(language.label.length > 0);
    assert.ok(language.extensions.length > 0);
    assert.ok(language.useFor.length > 0);
    assert.ok(language.rule.length > 0);
  }
});

test('a path finds its language', () => {
  assert.equal(languageForPath('src/main.rs')?.id, 'rust');
  assert.equal(languageForPath('web/app.js')?.id, 'javascript');
  assert.equal(languageForPath('web/style.css')?.id, 'css');
  assert.equal(languageForPath('web/theme.scss')?.id, 'scss');
  assert.equal(languageForPath('docs/page.mdx')?.id, 'mdx');
  assert.equal(languageForPath('README.md')?.id, 'markdown');
  assert.equal(languageForPath('noextension'), undefined);
});

test('a language is found by its id or its name', () => {
  assert.equal(languageById('rust')?.id, 'rust');
  assert.equal(languageById('Rust')?.id, 'rust');
  assert.equal(languageById('scss')?.id, 'scss');
  assert.equal(languageById('klingon'), undefined);
});

test('the prompt block names every language', () => {
  const prompt = languagePrompt();
  assert.match(prompt, /Rust/);
  assert.match(prompt, /SCSS/);
  assert.match(prompt, /MDX/);
  assert.equal(languageTable().length, LANGUAGES.length);
});

test('the planner knows the language rules and the repository map', () => {
  // The rules are the same for every task, so they live in the system prompt.
  // The per-task prompt carries the workspace and the map of this project.
  assert.match(SYSTEM_PROMPTS.planner, /Rust/);
  assert.match(SYSTEM_PROMPTS.planner, /SCSS/);
  assert.match(SYSTEM_PROMPTS.planner, /MDX/);
  assert.match(SYSTEM_PROMPTS.coder, /Rust/);

  const prompt = plannerUserPrompt('build a site', '/tmp/project', 'index.html\nstyle.css');
  assert.match(prompt, /Repository map/);
  assert.match(prompt, /index\.html/);
  assert.match(prompt, /\/tmp\/project/);
  assert.match(prompt, /build a site/);
});

test('the repository map counts the languages of the workspace', () => {
  const map = buildRepoMap('/tmp');
  assert.ok(map.text.includes('Workspace:'));
  assert.equal(typeof map.files, 'number');
  assert.equal(languageSummary({typescript: 2, rust: 1}), 'typescript 2 · rust 1');
  assert.equal(languageSummary({}), '');
});
