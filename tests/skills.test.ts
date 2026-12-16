import assert from 'node:assert/strict';
import {test} from 'node:test';

const {SKILLS, allSkills, filterSkills, findSkill, skillNames} = await import('../src/ui/skills.js');
const {parseCliArgs, helpText} = await import('../src/cli.js');

test('every skill has a name, a description and a category', () => {
  const names = new Set<string>();
  for (const skill of SKILLS) {
    assert.ok(skill.name.length > 0);
    assert.ok(skill.description.length > 0, `${skill.name} has no description`);
    assert.ok(
      ['session', 'provider', 'workspace', 'agent', 'user'].includes(skill.category),
      `${skill.name} has an unknown category`,
    );
    assert.equal(names.has(skill.name), false, `${skill.name} is registered twice`);
    names.add(skill.name);
  }
});

test('the skill set covers the workflow the user asked for', () => {
  const names = skillNames();
  for (const expected of [
    'help',
    'skills',
    'status',
    'doctor',
    'models',
    'provider',
    'model',
    'key',
    'api',
    'skill',
    'files',
    'read',
    'diff',
    'run',
    'test',
    'plan',
    'ask',
    'review',
    'explain',
    'workspace',
    'web',
    'app',
    'uiux',
    'integrate',
    'fix',
    'init',
    'clear',
    'languages',
    'lang',
    'translate-readme',
    'quit',
  ]) {
    assert.ok(names.includes(expected), `the /${expected} skill is missing`);
  }
  assert.ok(names.length >= 37, `expected at least 37 skills, found ${names.length}`);
});

test('the api skill is reachable under the names people type', () => {
  assert.equal(findSkill('api')?.name, 'api');
  assert.equal(findSkill('apikey')?.name, 'api');
  assert.equal(findSkill('api-key')?.name, 'api');
  assert.equal(findSkill('API')?.name, 'api');
});

test('skills are found by name and filtered for the palette', () => {
  assert.equal(findSkill('status')?.name, 'status');
  assert.equal(findSkill('STATUS')?.name, 'status');
  assert.equal(findSkill('nope'), undefined);

  const filtered = filterSkills('mo');
  assert.ok(filtered.some((skill) => skill.name === 'model'));
  assert.ok(filtered.some((skill) => skill.name === 'models'));
  assert.ok(filtered.every((skill) => skill.name.includes('mo') || skill.description.toLowerCase().includes('mo')));
  assert.equal(filterSkills('').length, allSkills().length);
});

test('the CLI understands the new flags', () => {
  const options = parseCliArgs([
    '--provider',
    'custom',
    '--base-url',
    'https://api.example.com/v1',
    '--api-style',
    'openai',
    '--auth-style',
    'bearer',
    '--configure',
  ]);
  assert.equal(options.configure, true);
  assert.equal(options.provider, 'custom');
  assert.equal(options.baseUrl, 'https://api.example.com/v1');
  assert.equal(options.apiStyle, 'openai');
  assert.equal(options.authStyle, 'bearer');
});

test('the help text mentions the new commands', () => {
  const help = helpText();
  assert.match(help, /--configure/);
  assert.match(help, /--list-providers/);
  assert.match(help, /\/skills/);
  assert.match(help, /\/doctor/);
  assert.match(help, /\/languages/);
  assert.match(help, /\/lang /);
  assert.match(help, /\/translate-readme/);
});

test('the language skill pins the language the agents use', async () => {
  const emitted: string[] = [];
  let pinned = '';
  const context = {
    preferredLanguage: '',
    setPreferredLanguage: (id: string) => {
      pinned = id;
    },
    emit: (kind: string, text: string) => {
      emitted.push(`${kind}:${text}`);
    },
  };

  await findSkill('lang')?.run(context as never, 'rust');
  assert.equal(pinned, 'rust');
  assert.match(emitted.join('\n'), /Rust/);

  await findSkill('lang')?.run(context as never, 'klingon');
  assert.equal(pinned, 'rust', 'an unknown language does not change the setting');
});

test('the language list shows every language of the registry', async () => {
  const emitted: string[] = [];
  const context = {
    preferredLanguage: '',
    setPreferredLanguage: () => undefined,
    emit: (kind: string, text: string) => {
      emitted.push(`${kind}:${text}`);
    },
  };

  await findSkill('languages')?.run(context as never, '');
  const text = emitted.join('\n');
  for (const wanted of ['rust', 'scss', 'mdx', 'javascript']) {
    assert.match(text, new RegExp(wanted), `${wanted} is missing from /languages`);
  }
});
