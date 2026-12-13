/**
 * The language registry.
 *
 * The agents do not guess from a file extension alone: the registry says which
 * language fits which kind of work, so a request for "a website" becomes
 * HTML + CSS + JavaScript, a request for "a fast CLI" becomes Rust, and a
 * request for "a documentation site" can become MDX.
 *
 * The registry is also what the `/languages` skill prints, so the user can see
 * exactly what the tool is able to write.
 */

export interface LanguageSpec {
  /** Stable id used by the `/lang <id>` skill. */
  id: string;
  /** The name shown to the user. */
  label: string;
  /** The file extensions that belong to this language. */
  extensions: string[];
  /** When this language is the right choice. */
  useFor: string;
  /** One rule the Coder has to follow for this language. */
  rule: string;
}

export const LANGUAGES: readonly LanguageSpec[] = [
  {
    id: 'typescript',
    label: 'TypeScript',
    extensions: ['.ts', '.tsx', '.mts', '.cts'],
    useFor: 'the CLI itself, Node services, typed application logic',
    rule: 'strict types, no `any` unless it is unavoidable, ES modules',
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    extensions: ['.js', '.jsx', '.mjs', '.cjs'],
    useFor: 'browser behaviour, small scripts, prototypes that need no build step',
    rule: 'ES modules, no build step unless the project already has one',
  },
  {
    id: 'rust',
    label: 'Rust',
    extensions: ['.rs'],
    useFor: 'native helpers, performance-critical work, CLIs with a real binary',
    rule: 'cargo project layout, `cargo clippy` and `cargo test` as verification',
  },
  {
    id: 'html',
    label: 'HTML',
    extensions: ['.html', '.htm'],
    useFor: 'the structure of a page or a component',
    rule: 'semantic elements, one <h1>, landmarks before decoration',
  },
  {
    id: 'css',
    label: 'CSS',
    extensions: ['.css'],
    useFor: 'layout, colour, typography, responsive behaviour',
    rule: 'custom properties for the design tokens, no fixed pixel heights',
  },
  {
    id: 'scss',
    label: 'SCSS',
    extensions: ['.scss', '.sass'],
    useFor: 'design systems and component styles that need nesting or mixins',
    rule: 'variables and mixins over copy-paste, keep nesting shallow',
  },
  {
    id: 'mdx',
    label: 'MDX',
    extensions: ['.mdx'],
    useFor: 'documentation pages that mix Markdown with React components',
    rule: 'valid Markdown, every JSX block closed, front matter when the site needs it',
  },
  {
    id: 'markdown',
    label: 'Markdown',
    extensions: ['.md', '.markdown'],
    useFor: 'READMEs, documentation, notes and translation files',
    rule: 'one H1, fenced code blocks with a language, no HTML unless needed',
  },
  {
    id: 'vue',
    label: 'Vue',
    extensions: ['.vue'],
    useFor: 'single-file components when the project is Vue based',
    rule: '`<script setup>`, props typed, no mixins in new code',
  },
  {
    id: 'python',
    label: 'Python',
    extensions: ['.py'],
    useFor: 'data work, tooling and automation scripts',
    rule: 'type hints on public functions, `pytest` as verification',
  },
  {
    id: 'go',
    label: 'Go',
    extensions: ['.go'],
    useFor: 'network services and small binaries',
    rule: 'gofmt formatted, `go test ./...` as verification',
  },
  {
    id: 'java',
    label: 'Java',
    extensions: ['.java'],
    useFor: 'enterprise backends and Android projects',
    rule: 'Maven/Gradle layout, no raw types, `mvn test` as verification',
  },
  {
    id: 'swift',
    label: 'Swift',
    extensions: ['.swift'],
    useFor: 'Apple platform apps and command line tools',
    rule: 'Swift Package Manager layout, `swift build` as verification',
  },
  {
    id: 'sql',
    label: 'SQL',
    extensions: ['.sql'],
    useFor: 'schema and migrations',
    rule: 'migrations are reversible, every query is parameterised',
  },
  {
    id: 'shell',
    label: 'Shell',
    extensions: ['.sh', '.bash'],
    useFor: 'automation that has to run on a machine without extra tools',
    rule: '`set -euo pipefail`, POSIX-safe paths, no secrets in the arguments',
  },
  {
    id: 'json',
    label: 'JSON',
    extensions: ['.json'],
    useFor: 'configuration and data files',
    rule: 'two-space indent, no comments, valid JSON only',
  },
  {
    id: 'yaml',
    label: 'YAML',
    extensions: ['.yml', '.yaml'],
    useFor: 'CI pipelines and deployment configuration',
    rule: 'no tabs, quote strings with special characters',
  },
  {
    id: 'toml',
    label: 'TOML',
    extensions: ['.toml'],
    useFor: 'project manifests and tool configuration',
    rule: 'one table per section, no duplicate keys',
  },
];

/** The language that owns a path, based on its extension. */
export function languageForPath(filePath: string): LanguageSpec | undefined {
  const clean = filePath.split(/[?#]/)[0] ?? '';
  const base = clean.slice(clean.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return undefined;
  const extension = base.slice(dot).toLowerCase();
  return LANGUAGES.find((language) => language.extensions.includes(extension));
}

/** The language with this id, e.g. "rust". */
export function languageById(id: string): LanguageSpec | undefined {
  const key = id.trim().toLowerCase();
  return LANGUAGES.find(
    (language) => language.id === key || language.label.toLowerCase() === key,
  );
}

/**
 * The short block the agents read.
 *
 * It stays small on purpose: the model already knows the languages, it only
 * needs to know which one this project prefers and when to switch.
 */
export function languagePrompt(): string {
  const lines = LANGUAGES.map(
    (language) =>
      `- ${language.label} (${language.extensions.join(' ')}): ${language.useFor}. ${language.rule}.`,
  );
  return ['Supported languages and when to use them:', ...lines].join('\n');
}

/** The full table for the `/languages` skill. */
export function languageTable(): string[] {
  return LANGUAGES.map(
    (language) =>
      `${language.id.padEnd(12)} ${language.label.padEnd(12)} ${language.extensions
        .join(' ')
        .padEnd(26)} ${language.useFor}`,
  );
}
