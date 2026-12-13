/**
 * The README translator.
 *
 * A README is mostly prose with code blocks in it, and a code block must never
 * be translated: a command that changes from `npm run build` to `npm 运行
 * build` is broken. The translator therefore cuts the code out first, sends
 * only the prose to the model and puts the code back byte for byte.
 *
 * The same idea is used by `scripts/translate-readme.mjs`, which translates
 * the README of this repository for the published languages. This module is
 * the same logic for the workspace the user is working in.
 */
export interface ReadmeLanguage {
  /** The code used in the file name, e.g. "zh-CN". */
  code: string;
  /** The name of the language for the model. */
  name: string;
  /** The name written in the language itself. */
  label: string;
  /** The file the translation is written to. */
  file: string;
}

export const README_LANGUAGES: readonly ReadmeLanguage[] = [
  {code: 'zh-CN', name: 'Simplified Chinese (Mandarin)', label: '简体中文', file: 'README.zh-CN.md'},
  {code: 'zh-TW', name: 'Traditional Chinese', label: '繁體中文', file: 'README.zh-TW.md'},
  {code: 'pt-BR', name: 'Brazilian Portuguese', label: 'Português (Brasil)', file: 'README.pt-BR.md'},
  {code: 'bn', name: 'Bengali', label: 'বাংলা', file: 'README.bn.md'},
  {code: 'hi', name: 'Hindi', label: 'हिन्दी', file: 'README.hi.md'},
  {code: 'es', name: 'Spanish', label: 'Español', file: 'README.es.md'},
  {code: 'fr', name: 'French', label: 'Français', file: 'README.fr.md'},
  {code: 'de', name: 'German', label: 'Deutsch', file: 'README.de.md'},
  {code: 'ja', name: 'Japanese', label: '日本語', file: 'README.ja.md'},
  {code: 'ko', name: 'Korean', label: '한국어', file: 'README.ko.md'},
  {code: 'ar', name: 'Arabic', label: 'العربية', file: 'README.ar.md'},
  {code: 'ru', name: 'Russian', label: 'Русский', file: 'README.ru.md'},
];

/** The language with this code, e.g. "zh-CN". */
export function readmeLanguage(code: string): ReadmeLanguage | undefined {
  const key = code.trim().toLowerCase();
  return README_LANGUAGES.find(
    (language) => language.code.toLowerCase() === key || language.label === key,
  );
}

export interface MaskedDocument {
  /** The prose, with a marker where every code block was. */
  text: string;
  /** The code blocks, in the order they appeared. */
  blocks: string[];
}

/**
 * Cut the code blocks out of a document.
 *
 * Every block is replaced by a one-line marker, so the model sees the shape
 * of the document without the code.
 */
export function maskCode(text: string): MaskedDocument {
  const lines = text.split('\n');
  const blocks: string[] = [];
  const out: string[] = [];
  let code: string[] | null = null;
  let fence = '';

  for (const line of lines) {
    const match = /^\s*(```+|~~~+)/.exec(line);
    const marker = match?.[1] ?? '';
    if (code) {
      code.push(line);
      if (marker && marker.startsWith(fence)) {
        blocks.push(code.join('\n'));
        code = null;
        fence = '';
        out.push(`<!-- code:${blocks.length - 1} -->`);
      }
      continue;
    }
    if (marker) {
      code = [line];
      fence = marker;
      continue;
    }
    out.push(line);
  }
  // An unclosed fence is kept as it is: the document is broken, but the
  // translation must not silently lose the text.
  if (code) {
    blocks.push(code.join('\n'));
    out.push(`<!-- code:${blocks.length - 1} -->`);
  }

  return {text: out.join('\n'), blocks};
}

/** Put the code blocks back where the markers are. */
export function restoreCode(text: string, blocks: readonly string[]): string {
  return text.replace(/<!--\s*code:(\d+)\s*-->/g, (marker, index: string) => {
    const block = blocks[Number(index)];
    return block ?? marker;
  });
}

/**
 * Split the prose into chunks that fit into one request.
 *
 * The split happens at a blank line, so a paragraph never ends up in two
 * pieces.
 */
export function splitProse(text: string, maxChars = 4200): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const paragraph of text.split(/\n{2,}/)) {
    const candidate = current ? `${current}\n\n${paragraph}` : paragraph;
    if (candidate.length > maxChars && current) {
      chunks.push(current);
      current = paragraph;
      continue;
    }
    current = candidate;
  }
  if (current.trim()) chunks.push(current);
  return chunks;
}

/** The instruction that is sent with every chunk. */
export function translationPrompt(languageName: string): string {
  return [
    `Translate the Markdown text below into ${languageName}.`,
    '',
    'Rules:',
    '- Keep every heading, its level and its order.',
    '- Keep the Markdown structure: lists, tables, links and emphasis stay as they are.',
    '- Keep the inline code, the file names and the commands exactly as they are.',
    '- Keep the meaning exact; do not add or remove information.',
    '- Answer with the translation only, without comments and without a code fence around it.',
  ].join('\n');
}

/**
 * Put one translated chunk back together with its code blocks.
 *
 * A well behaved model keeps the `<!-- code:0 -->` markers, but a model that
 * drops one must never cost the user a code block: the missing block is put
 * back at the end of the chunk instead of disappearing.
 */
function restoreChunk(original: string, reply: string, blocks: readonly string[]): string {
  const markers = [...original.matchAll(/<!--\s*code:(\d+)\s*-->/g)].map((match) =>
    Number(match[1]),
  );
  if (markers.length === 0) return reply;

  const missing: string[] = [];
  for (const index of markers) {
    const pattern = new RegExp(`<!--\\s*code:${index}\\s*-->`);
    if (pattern.test(reply)) continue;
    const block = blocks[index];
    if (block) missing.push(block);
  }

  let out = restoreCode(reply, blocks);
  if (missing.length > 0) out = `${out.trimEnd()}\n\n${missing.join('\n\n')}`;
  return out;
}

/**
 * Translate a whole document.
 *
 * The code blocks never reach the model: they are cut out, the prose is
 * translated chunk by chunk and the code is put back afterwards.
 */
export type TranslateFn = (text: string, languageName: string) => Promise<string>;

export async function translateDocument(
  translate: TranslateFn,
  source: string,
  languageName: string,
  onProgress?: (done: number, total: number) => void,
): Promise<string> {
  const masked = maskCode(source);
  const chunks = splitProse(masked.text);
  const translated: string[] = [];
  for (const [index, chunk] of chunks.entries()) {
    onProgress?.(index, chunks.length);
    const reply = await translate(chunk, languageName);
    translated.push(restoreChunk(chunk, reply.trim(), masked.blocks));
  }
  onProgress?.(chunks.length, chunks.length);
  return translated.join('\n\n');
}
