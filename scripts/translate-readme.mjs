#!/usr/bin/env node
/**
 * Translate the README with the configured model.
 *
 *   npm run translate-readme -- --lang zh-CN
 *   npm run translate-readme -- --lang pt-BR
 *   npm run translate-readme -- --all
 *
 * The script is deliberately conservative:
 * - fenced code blocks are cut out before the model sees anything, kept
 *   byte-for-byte, and put back afterwards, so a command can never be mangled;
 * - prose is split at top-level headings and never inside a code fence;
 * - the translated headings are counted and the model is asked again if a
 *   heading disappeared or an extra one appeared;
 * - the table-of-contents anchors are rewritten for the translated headings;
 * - the output is written atomically, and an existing translation is not
 *   overwritten unless `--force` is passed;
 * - the API key is read from the normal configuration and is never printed.
 */
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import {resolveConfig, configPath} from '../dist/src/config.js';
import {LlmClient} from '../dist/src/llm/client.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const sourcePath = path.join(root, 'README.md');
const MAX_CHUNK_CHARS = 4200;

/** Language names used in the prompt and in the generated title. */
const LANGUAGES = {
  'zh-CN': {name: 'Simplified Chinese (Mandarin)', label: '简体中文', file: 'README.zh-CN.md'},
  'zh-TW': {name: 'Traditional Chinese', label: '繁體中文', file: 'README.zh-TW.md'},
  'pt-BR': {name: 'Brazilian Portuguese', label: 'Português (Brasil)', file: 'README.pt-BR.md'},
  bn: {name: 'Bengali', label: 'বাংলা', file: 'README.bn.md'},
  hi: {name: 'Hindi', label: 'हिन्दी', file: 'README.hi.md'},
  es: {name: 'Spanish', label: 'Español', file: 'README.es.md'},
  fr: {name: 'French', label: 'Français', file: 'README.fr.md'},
  de: {name: 'German', label: 'Deutsch', file: 'README.de.md'},
  ja: {name: 'Japanese', label: '日本語', file: 'README.ja.md'},
  ko: {name: 'Korean', label: '한국어', file: 'README.ko.md'},
  ar: {name: 'Arabic', label: 'العربية', file: 'README.ar.md'},
  ru: {name: 'Russian', label: 'Русский', file: 'README.ru.md'},
};

/** The languages that are actually committed to the repository. */
const PUBLISHED = ['zh-CN', 'pt-BR', 'bn'];

const args = parseArgs({
  options: {
    lang: {type: 'string'},
    all: {type: 'boolean', default: false},
    force: {type: 'boolean', default: false},
    'dry-run': {type: 'boolean', default: false},
  },
  allowPositionals: false,
});

/**
 * Cut the document into prose and fenced code, then replace every code block
 * with a one-line marker. The model translates the prose around the markers;
 * the code itself never leaves this file.
 */
function maskCode(text) {
  const lines = text.split('\n');
  const blocks = [];
  const out = [];
  let code = null;

  const flush = () => {
    if (code !== null) {
      const index = blocks.length;
      blocks.push(code.join('\n'));
      out.push(`@@CODE_BLOCK_${index}@@`);
      code = null;
    }
  };

  for (const line of lines) {
    if (line.startsWith('```')) {
      if (code === null) code = [line];
      else {
        code.push(line);
        flush();
      }
    } else if (code !== null) {
      code.push(line);
    } else {
      out.push(line);
    }
  }
  flush();
  return {text: out.join('\n'), blocks};
}

function splitProse(text, limit) {
  const lines = text.split('\n');
  const chunks = [];
  let current = [];
  let size = 0;

  const flush = () => {
    if (current.length === 0) return;
    chunks.push(current.join('\n'));
    current = [];
    size = 0;
  };

  for (const line of lines) {
    const isHeading = /^##\s+/.test(line);
    const isMarker = /^@@CODE_BLOCK_\d+@@$/.test(line);
    if (isHeading && current.length > 0 && size > limit * 0.4) flush();
    current.push(line);
    size += line.length + 1;
    // A marker stands alone so a chunk boundary can never land inside code.
    if (size >= limit && !isMarker) flush();
  }
  flush();
  return chunks;
}

function markersIn(text) {
  return [...text.matchAll(/@@CODE_BLOCK_(\d+)@@/g)].map((match) => match[1]);
}

function restoreCode(text, blocks) {
  return text.replace(/@@CODE_BLOCK_(\d+)@@/g, (whole, index) => blocks[Number(index)] ?? whole);
}

function headingCount(text) {
  return (text.match(/^##\s+/gm) ?? []).length;
}

/**
 * Chunks are trimmed before they are joined, so a heading can end up directly
 * under the previous paragraph. Markdown accepts it, but a blank line is what
 * every other heading in the document has.
 */
function spaceHeadings(text) {
  const lines = text.split('\n');
  const out = [];
  let inFence = false;
  for (const line of lines) {
    if (line.startsWith('```')) inFence = !inFence;
    if (!inFence && /^##\s+/.test(line) && out.length > 0 && out[out.length - 1] !== '') {
      out.push('');
    }
    out.push(line);
  }
  return out.join('\n');
}

/** GitHub's heading slug, near enough for the numbered section links. */
function slugify(text) {
  return text
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\p{M}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

/**
 * The table of contents was written for the English headings. Translate the
 * labels (the model already did) and point each link at the translated
 * heading, otherwise every item is a dead anchor.
 */
function fixAnchors(body) {
  const headings = new Map();
  for (const match of body.matchAll(/^##\s+(\d+)\.\s+(.+)$/gm)) {
    headings.set(match[1], `${match[1]}-${slugify(match[2])}`);
  }
  if (headings.size === 0) return body;
  return body.replace(/href="#(\d+)-[^"]*"/g, (whole, number) => {
    const slug = headings.get(number);
    return slug ? `href="#${slug}"` : whole;
  });
}

function languageHeader(lang) {
  const language = LANGUAGES[lang];
  const others = PUBLISHED.filter((code) => code !== lang)
    .map((code) => `<a href="${LANGUAGES[code].file}">${LANGUAGES[code].label}</a>`);
  return [
    `<p align="center">`,
    `  <b>${language.label}</b> · <a href="README.md">English</a>`,
    `</p>`,
    ``,
    `> This is a translation of the English README. The English version is the`,
    `> source of truth. If a command and a paragraph disagree, run the command.`,
    `>`,
    `> Also available in: ${others.join(' · ')}`,
    ``,
    `<hr>`,
    ``,
  ].join('\n');
}

async function translateChunk(client, chunk, language, attempt = 1) {
  const system = [
    `You are a professional technical translator. Translate the user's Markdown`,
    `text from English into ${language}.`,
    ``,
    `Rules:`,
    `- Translate prose and headings. Keep the number of level-2 headings.`,
    `- Do NOT translate or modify inline code, URLs, file paths, command names,`,
    `  environment variables, HTML tags, image paths or the names of the four`,
    `  agents (Planner, Coder, Reviewer, Executor).`,
    `- Leave badges, the language switcher and the license text intact.`,
    `- Keep the Markdown structure: lists stay lists, tables stay tables,`,
    `  blank lines and emphasis stay where they are.`,
    `- Do not add commentary, a preface, a closing note or code fences. Return`,
    `  only the translated Markdown.`,
    `- Lines like @@CODE_BLOCK_0@@ are placeholders for code blocks. Keep each`,
    `  placeholder exactly as written, on its own line, in the same order. Never`,
    `  translate, remove or duplicate a placeholder.`,
    `- If a sentence is ambiguous, choose the reading a developer would expect.`,
    ...(attempt > 1
      ? [
          `- The previous attempt changed the number of level-2 headings. Keep every`,
          `  heading exactly once.`,
        ]
      : []),
  ].join('\n');

  const reply = await client.chat(
    [
      {role: 'system', content: system},
      {
        role: 'user',
        content: `Translate this Markdown section into ${language}:\n\n${chunk}`,
      },
    ],
    {temperature: 0.1, maxTokens: 12_000, timeoutMs: 240_000, retries: 2},
  );

  let cleaned = reply.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:markdown|md)?\s*\n/i, '').replace(/\n```\s*$/i, '');
  }
  cleaned = cleaned.replace(/^```[a-z-]*\s*\n/i, '').replace(/\n```\s*$/i, '').trim();

  // A translation that drops or duplicates a heading or a code placeholder
  // breaks the document structure. Try again, up to three times.
  const before = markersIn(chunk).join(',');
  const after = markersIn(cleaned).join(',');
  if ((headingCount(cleaned) !== headingCount(chunk) || before !== after) && attempt < 3) {
    return translateChunk(client, chunk, language, attempt + 1);
  }
  return cleaned;
}

function checkTranslatedText(source, translated) {
  if (headingCount(source) !== headingCount(translated)) {
    throw new Error(
      `the model changed the number of headings (${headingCount(source)} → ${headingCount(translated)})`,
    );
  }
  const before = markersIn(source).join(',');
  const after = markersIn(translated).join(',');
  if (before !== after) {
    throw new Error(`the model changed the code-block placeholders (${before} → ${after})`);
  }
  if (translated.includes('```')) {
    throw new Error('the model added a code fence');
  }
}

async function translate(lang, force, dryRun) {
  const language = LANGUAGES[lang];
  if (!language) {
    throw new Error(`Unknown language "${lang}". Known: ${Object.keys(LANGUAGES).join(', ')}`);
  }
  const outputPath = path.join(root, language.file);
  if (fs.existsSync(outputPath) && !force) {
    console.log(`skip ${language.file} (already exists; pass --force to regenerate)`);
    return;
  }

  const config = resolveConfig({workspace: root});
  if (!config.apiKey && config.provider !== 'ollama' && config.provider !== 'lmstudio') {
    throw new Error(
      `No API key configured (${configPath()}). Run "veronica" once and use /api, or set VERONICA_API_KEY.`,
    );
  }
  const client = new LlmClient({
    providerId: config.provider,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    model: config.model,
    style: config.apiStyle,
    auth: config.authStyle,
    allowedHosts: config.allowedHosts,
  });

  const source = fs.readFileSync(sourcePath, 'utf8').replace(/\r\n/g, '\n');
  // Drop the English-only header block; the translated file gets its own.
  const body = source.replace(/^<p align="center">[\s\S]*?<\/p>\s*/i, '');
  const masked = maskCode(body);
  const chunks = splitProse(masked.text, MAX_CHUNK_CHARS);
  console.log(
    `${path.basename(sourcePath)}: ${source.length.toLocaleString()} chars, ` +
      `${chunks.length} chunk(s), ${masked.blocks.length} code block(s) → ${language.file}`,
  );
  if (dryRun) {
    chunks.forEach((chunk, index) => {
      const heading = chunk.split('\n').find((line) => /^##\s+/.test(line)) ?? '(prose)';
      console.log(`  ${index + 1}. ${heading}  (${chunk.length} chars)`);
    });
    return;
  }

  const translated = [];
  for (const [index, chunk] of chunks.entries()) {
    process.stdout.write(`  translating ${index + 1}/${chunks.length}… `);
    const result = await translateChunk(client, chunk, language.name);
    checkTranslatedText(chunk, result);
    translated.push(result);
    console.log('done');
  }

  const restored = restoreCode(translated.join('\n'), masked.blocks);
  if ((restored.match(/^```/gm) ?? []).length !== (body.match(/^```/gm) ?? []).length) {
    throw new Error('the restored document lost a code fence');
  }
  const output = `${languageHeader(lang)}${spaceHeadings(fixAnchors(restored))}\n`;
  const temporary = `${outputPath}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, output, 'utf8');
  fs.renameSync(temporary, outputPath);
  console.log(`wrote ${language.file} (${output.length.toLocaleString()} chars)`);
}

const requested = args.values.all ? Object.keys(LANGUAGES) : args.values.lang ? [args.values.lang] : [];
if (requested.length === 0) {
  console.error('Usage: npm run translate-readme -- --lang zh-CN   (or --all)');
  process.exitCode = 1;
} else {
  for (const lang of requested) {
    try {
      await translate(lang, Boolean(args.values.force), Boolean(args.values['dry-run']));
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
