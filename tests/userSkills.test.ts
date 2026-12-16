import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const {
  createUserSkill,
  globalSkillsDir,
  installUserSkill,
  loadUserSkills,
  parseSkillFile,
  projectSkillsDir,
  removeUserSkill,
  skillFileName,
} = await import('../src/ui/userSkills.js');

interface Sandbox {
  workspace: string;
  configRoot: string;
}

/**
 * Every test runs against a fake workspace and a fake "global" directory.
 * `VERONICA_CONFIG_DIR` is the override the module honours for the global
 * skills directory, so the real user configuration directory is never touched.
 */
async function withSandbox(run: (sandbox: Sandbox) => void | Promise<void>): Promise<void> {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-skills-workspace-'));
  const configRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-skills-config-'));
  const previous = process.env.VERONICA_CONFIG_DIR;
  process.env.VERONICA_CONFIG_DIR = configRoot;
  try {
    await run({workspace, configRoot});
  } finally {
    if (previous === undefined) delete process.env.VERONICA_CONFIG_DIR;
    else process.env.VERONICA_CONFIG_DIR = previous;
    fs.rmSync(workspace, {recursive: true, force: true});
    fs.rmSync(configRoot, {recursive: true, force: true});
  }
}

function writeSkillFile(dir: string, fileName: string, content: string): string {
  fs.mkdirSync(dir, {recursive: true});
  const target = path.join(dir, fileName);
  fs.writeFileSync(target, content, 'utf8');
  return target;
}

test('the global skills directory follows the config directory override', async () => {
  await withSandbox(({configRoot}) => {
    assert.equal(globalSkillsDir(), path.join(configRoot, 'skills'));
  });
});

test('the project skills directory lives inside the workspace', async () => {
  await withSandbox(({workspace}) => {
    assert.equal(projectSkillsDir(workspace), path.join(workspace, '.veronica', 'skills'));
  });
});

test('a skill file name is derived from the skill name', async () => {
  await withSandbox(() => {
    assert.equal(skillFileName('deploy'), 'deploy.md');
    // A hostile name is sanitised: no path separator and no "..".
    const hostile = skillFileName('../escape');
    assert.equal(hostile, '-escape.md');
    assert.equal(hostile.includes(path.sep), false);
    assert.equal(hostile.includes('..'), false);
  });
});

test('markdown front matter is parsed into a skill definition', async () => {
  await withSandbox(({workspace}) => {
    const source = path.join(workspace, 'deploy.md');
    const definition = parseSkillFile(
      [
        '---',
        'name: deploy',
        'description: Deploy the app to production',
        '---',
        'Run the deployment checklist, then report what changed.',
      ].join('\n'),
      source,
    );
    assert.ok(definition);
    assert.equal(definition.name, 'deploy');
    assert.equal(definition.description, 'Deploy the app to production');
    assert.equal(definition.instructions, 'Run the deployment checklist, then report what changed.');
    assert.equal(definition.source, source);
  });
});

test('front matter names are lowercased and the description is optional', async () => {
  await withSandbox(({workspace}) => {
    const definition = parseSkillFile(
      ['---', 'name: Deploy', '---', 'Body text.'].join('\n'),
      path.join(workspace, 'deploy.md'),
    );
    assert.ok(definition);
    assert.equal(definition.name, 'deploy');
    assert.equal(definition.description, '');
    assert.equal(definition.instructions, 'Body text.');
  });
});

test('JSON skills are parsed', async () => {
  await withSandbox(({workspace}) => {
    const definition = parseSkillFile(
      JSON.stringify({
        name: 'audit',
        description: 'Audit the repository',
        instructions: 'Look for security problems.',
      }),
      path.join(workspace, 'audit.json'),
    );
    assert.ok(definition);
    assert.equal(definition.name, 'audit');
    assert.equal(definition.description, 'Audit the repository');
    assert.equal(definition.instructions, 'Look for security problems.');
  });
});

test('a file without a usable name is rejected', async () => {
  await withSandbox(({workspace}) => {
    assert.equal(parseSkillFile('---\ndescription: no name\n---\nBody.', path.join(workspace, 'x.md')), null);
    assert.equal(parseSkillFile('---\nname: ../escape\n---\nBody.', path.join(workspace, 'x.md')), null);
    assert.equal(parseSkillFile('---\nname: -leading\n---\nBody.', path.join(workspace, 'x.md')), null);
    assert.equal(parseSkillFile('{"description": "no name"}', path.join(workspace, 'x.json')), null);
    assert.equal(parseSkillFile('not a skill at all', path.join(workspace, 'x.md')), null);
  });
});

test('skills are loaded from both directories and sorted by name', async () => {
  await withSandbox(({workspace, configRoot}) => {
    writeSkillFile(
      path.join(configRoot, 'skills'),
      'deploy.md',
      ['---', 'name: deploy', 'description: global deploy', '---', 'Global body.'].join('\n'),
    );
    writeSkillFile(
      path.join(configRoot, 'skills'),
      'audit.md',
      ['---', 'name: audit', '---', 'Audit body.'].join('\n'),
    );
    writeSkillFile(
      path.join(workspace, '.veronica', 'skills'),
      'release.md',
      ['---', 'name: release', '---', 'Release body.'].join('\n'),
    );

    const skills = loadUserSkills(workspace);
    assert.deepEqual(
      skills.map(skill => skill.name),
      ['audit', 'deploy', 'release'],
    );
    assert.ok(path.isAbsolute(skills[0]!.source));
  });
});

test('invalid files are skipped and a project skill wins over a global one', async () => {
  await withSandbox(({workspace, configRoot}) => {
    const globalDir = path.join(configRoot, 'skills');
    const projectDir = path.join(workspace, '.veronica', 'skills');
    writeSkillFile(globalDir, 'deploy.md', ['---', 'name: deploy', '---', 'Global body.'].join('\n'));
    writeSkillFile(globalDir, 'broken.md', 'no front matter at all');
    writeSkillFile(globalDir, 'ignored.txt', 'not a skill file');
    writeSkillFile(projectDir, 'deploy.md', ['---', 'name: deploy', '---', 'Project body.'].join('\n'));

    const skills = loadUserSkills(workspace);
    assert.equal(skills.length, 1);
    assert.equal(skills[0]!.name, 'deploy');
    assert.equal(skills[0]!.instructions, 'Project body.');
    assert.equal(skills[0]!.source, path.join(projectDir, 'deploy.md'));
  });
});

test('a missing skills directory is not an error', async () => {
  await withSandbox(({workspace}) => {
    assert.deepEqual(loadUserSkills(path.join(workspace, 'does-not-exist')), []);
  });
});

test('creating a skill writes a template into the global directory', async () => {
  await withSandbox(({workspace, configRoot}) => {
    const definition = createUserSkill('deploy', workspace);
    assert.equal(definition.name, 'deploy');
    assert.equal(definition.source, path.join(configRoot, 'skills', 'deploy.md'));
    assert.ok(fs.existsSync(definition.source));
    assert.match(fs.readFileSync(definition.source, 'utf8'), /name: deploy/);
    assert.equal(loadUserSkills(workspace).length, 1);
  });
});

test('creating a skill refuses to overwrite an existing file without force', async () => {
  await withSandbox(({workspace}) => {
    createUserSkill('deploy', workspace);
    assert.throws(() => createUserSkill('deploy', workspace), /already exists/);

    const forced = createUserSkill('deploy', workspace, {force: true});
    assert.equal(forced.name, 'deploy');
  });
});

test('creating a skill rejects an invalid name', async () => {
  await withSandbox(({workspace}) => {
    assert.throws(() => createUserSkill('../escape', workspace), /not a valid skill name/);
  });
});

test('a skill can be installed from a local path', async () => {
  await withSandbox(async ({workspace, configRoot}) => {
    const source = writeSkillFile(
      workspace,
      'downloaded.md',
      ['---', 'name: deploy', 'description: Deploy the app', '---', 'Deployment steps.'].join('\n'),
    );
    const definition = await installUserSkill(source, workspace);
    assert.equal(definition.name, 'deploy');
    assert.equal(definition.description, 'Deploy the app');
    assert.equal(definition.instructions, 'Deployment steps.');
    assert.equal(definition.source, path.join(configRoot, 'skills', 'deploy.md'));
    assert.ok(fs.existsSync(definition.source));
    assert.equal(loadUserSkills(workspace)[0]!.name, 'deploy');
  });
});

test('installing a JSON skill keeps it loadable', async () => {
  await withSandbox(async ({workspace, configRoot}) => {
    const source = writeSkillFile(
      workspace,
      'audit.json',
      JSON.stringify({name: 'audit', description: 'Audit', instructions: 'Find bugs.'}),
    );
    const definition = await installUserSkill(source, workspace);
    assert.equal(definition.source, path.join(configRoot, 'skills', 'audit.json'));
    assert.equal(loadUserSkills(workspace)[0]!.instructions, 'Find bugs.');
  });
});

test('installing refuses to overwrite an existing skill without force', async () => {
  await withSandbox(async ({workspace}) => {
    const source = writeSkillFile(
      workspace,
      'downloaded.md',
      ['---', 'name: deploy', '---', 'Deployment steps.'].join('\n'),
    );
    await installUserSkill(source, workspace);
    await assert.rejects(() => installUserSkill(source, workspace), /already exists/);
    const forced = await installUserSkill(source, workspace, {force: true});
    assert.equal(forced.name, 'deploy');
  });
});

test('installing rejects a file with an invalid name', async () => {
  await withSandbox(async ({workspace}) => {
    const source = writeSkillFile(workspace, 'bad.md', ['---', 'name: ../escape', '---', 'Body.'].join('\n'));
    await assert.rejects(() => installUserSkill(source, workspace), /valid name/);
  });
});

test('installing rejects a non-TLS URL before any request is made', async () => {
  await withSandbox(async ({workspace}) => {
    // No network access happens here: the http:// URL is rejected up front.
    await assert.rejects(() => installUserSkill('http://example.com/deploy.md', workspace), /https/);
  });
});

test('removing a skill deletes the file and reports a missing skill', async () => {
  await withSandbox(({workspace}) => {
    const definition = createUserSkill('deploy', workspace);
    const result = removeUserSkill('deploy', workspace);
    assert.equal(result.removed, true);
    assert.equal(fs.existsSync(definition.source), false);

    const missing = removeUserSkill('deploy', workspace);
    assert.equal(missing.removed, false);
    assert.ok(missing.reason);
    assert.match(missing.reason, /not found/i);
  });
});

test('removing a project skill deletes the project file', async () => {
  await withSandbox(({workspace}) => {
    const projectDir = path.join(workspace, '.veronica', 'skills');
    const file = writeSkillFile(projectDir, 'deploy.md', ['---', 'name: deploy', '---', 'Body.'].join('\n'));
    const result = removeUserSkill('deploy', workspace);
    assert.equal(result.removed, true);
    assert.equal(fs.existsSync(file), false);
  });
});
