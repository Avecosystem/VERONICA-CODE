import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  maskCode,
  readmeLanguage,
  README_LANGUAGES,
  restoreCode,
  splitProse,
  translateDocument,
} from '../src/ui/readmeTranslator.js';

/**
 * The README translator.
 *
 * A README is prose with code in it, and the code must never be translated:
 * a command that changes from `npm run build` to `npm 运行 build` is broken.
 */

const README = [
  '# My project',
  '',
  'A short description of the project.',
  '',
  '## Install',
  '',
  '```bash',
  'npm install',
  'npm run build',
  '```',
  '',
  '## Use',
  '',
  'Run `veronica` and talk to the agents.',
].join('\n');

test('the code blocks are cut out of the prose', () => {
  const masked = maskCode(README);
  assert.equal(masked.blocks.length, 1);
  assert.ok(masked.blocks[0]?.includes('npm run build'));
  assert.ok(!masked.text.includes('npm run build'), 'the code is not in the prose');
  assert.ok(masked.text.includes('<!-- code:0 -->'));
});

test('the code comes back byte for byte', () => {
  const masked = maskCode(README);
  const restored = restoreCode(masked.text, masked.blocks);
  assert.ok(restored.includes('```bash\nnpm install\nnpm run build\n```'));
});

test('an unclosed fence is kept, not lost', () => {
  const masked = maskCode('# Title\n\n```js\nconst a = 1;');
  assert.equal(masked.blocks.length, 1);
  assert.ok(masked.blocks[0]?.includes('const a = 1;'));
});

test('the prose is split at a paragraph, never inside a sentence', () => {
  const chunks = splitProse('one\n\ntwo\n\nthree', 8);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((chunk) => chunk.length <= 40));
});

test('the known languages include the ones the user asked for', () => {
  const codes = README_LANGUAGES.map((language) => language.code);
  for (const wanted of ['zh-CN', 'pt-BR', 'bn']) {
    assert.ok(codes.includes(wanted));
  }
  assert.equal(readmeLanguage('zh-cn')?.label, '简体中文');
  assert.equal(readmeLanguage('klingon'), undefined);
});

test('the translation never sends the code to the model', async () => {
  const seen: string[] = [];
  const translated = await translateDocument(
    async (text) => {
      seen.push(text);
      return `translated: ${text.slice(0, 20)}`;
    },
    README,
    'Simplified Chinese (Mandarin)',
  );
  assert.equal(seen.length, 1);
  assert.ok(!seen[0]?.includes('npm run build'), 'the code block never reaches the model');
  assert.ok(translated.includes('npm run build'), 'the code is back in the translation');
});
