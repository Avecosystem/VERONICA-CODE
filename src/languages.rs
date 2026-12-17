//! The language registry.
//!
//! The agents do not guess from a file extension alone: the registry says
//! which language fits which kind of work, so a request for "a website"
//! becomes HTML + CSS + JavaScript, a request for "a fast CLI" becomes
//! Rust, and a request for "a documentation site" can become MDX.
//!
//! Rust leads the list because it is the language this tool itself is
//! written in — the order is also the order the prompt block prints.

/// One language the tool knows how to write.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LanguageSpec {
    /// Stable id, e.g. `rust`.
    pub id: &'static str,
    /// The name shown to the user.
    pub label: &'static str,
    /// The file extensions that belong to this language, dot included.
    pub extensions: &'static [&'static str],
    /// When this language is the right choice.
    pub use_for: &'static str,
    /// One rule the Coder has to follow for this language.
    pub rule: &'static str,
}

/// Every language in the registry, best-known first.
pub const LANGUAGES: &[LanguageSpec] = &[
    LanguageSpec {
        id: "rust",
        label: "Rust",
        extensions: &[".rs"],
        use_for: "native helpers, performance-critical work, CLIs with a real binary — including this tool itself",
        rule: "cargo project layout, `cargo clippy` and `cargo test` as verification",
    },
    LanguageSpec {
        id: "typescript",
        label: "TypeScript",
        extensions: &[".ts", ".tsx", ".mts", ".cts"],
        use_for: "the CLI itself, Node services, typed application logic",
        rule: "strict types, no `any` unless it is unavoidable, ES modules",
    },
    LanguageSpec {
        id: "javascript",
        label: "JavaScript",
        extensions: &[".js", ".jsx", ".mjs", ".cjs"],
        use_for: "browser behaviour, small scripts, prototypes that need no build step",
        rule: "ES modules, no build step unless the project already has one",
    },
    LanguageSpec {
        id: "html",
        label: "HTML",
        extensions: &[".html", ".htm"],
        use_for: "the structure of a page or a component",
        rule: "semantic elements, one <h1>, landmarks before decoration",
    },
    LanguageSpec {
        id: "css",
        label: "CSS",
        extensions: &[".css"],
        use_for: "layout, colour, typography, responsive behaviour",
        rule: "custom properties for the design tokens, no fixed pixel heights",
    },
    LanguageSpec {
        id: "scss",
        label: "SCSS",
        extensions: &[".scss", ".sass"],
        use_for: "design systems and component styles that need nesting or mixins",
        rule: "variables and mixins over copy-paste, keep nesting shallow",
    },
    LanguageSpec {
        id: "mdx",
        label: "MDX",
        extensions: &[".mdx"],
        use_for: "documentation pages that mix Markdown with React components",
        rule: "valid Markdown, every JSX block closed, front matter when the site needs it",
    },
    LanguageSpec {
        id: "markdown",
        label: "Markdown",
        extensions: &[".md", ".markdown"],
        use_for: "READMEs, documentation, notes and translation files",
        rule: "one H1, fenced code blocks with a language, no HTML unless needed",
    },
    LanguageSpec {
        id: "python",
        label: "Python",
        extensions: &[".py"],
        use_for: "data work, tooling and automation scripts",
        rule: "type hints on public functions, `pytest` as verification",
    },
    LanguageSpec {
        id: "vue",
        label: "Vue",
        extensions: &[".vue"],
        use_for: "single-file components when the project is Vue based",
        rule: "`<script setup>`, props typed, no mixins in new code",
    },
    LanguageSpec {
        id: "go",
        label: "Go",
        extensions: &[".go"],
        use_for: "network services and small binaries",
        rule: "gofmt formatted, `go test ./...` as verification",
    },
    LanguageSpec {
        id: "java",
        label: "Java",
        extensions: &[".java"],
        use_for: "enterprise backends and Android projects",
        rule: "Maven/Gradle layout, no raw types, `mvn test` as verification",
    },
    LanguageSpec {
        id: "swift",
        label: "Swift",
        extensions: &[".swift"],
        use_for: "Apple platform apps and command line tools",
        rule: "Swift Package Manager layout, `swift build` as verification",
    },
    LanguageSpec {
        id: "sql",
        label: "SQL",
        extensions: &[".sql"],
        use_for: "schema and migrations",
        rule: "migrations are reversible, every query is parameterised",
    },
    LanguageSpec {
        id: "shell",
        label: "Shell",
        extensions: &[".sh", ".bash"],
        use_for: "automation that has to run on a machine without extra tools",
        rule: "`set -euo pipefail`, POSIX-safe paths, no secrets in the arguments",
    },
    LanguageSpec {
        id: "json",
        label: "JSON",
        extensions: &[".json"],
        use_for: "configuration and data files",
        rule: "two-space indent, no comments, valid JSON only",
    },
    LanguageSpec {
        id: "yaml",
        label: "YAML",
        extensions: &[".yml", ".yaml"],
        use_for: "CI pipelines and deployment configuration",
        rule: "no tabs, quote strings with special characters",
    },
    LanguageSpec {
        id: "toml",
        label: "TOML",
        extensions: &[".toml"],
        use_for: "project manifests and tool configuration",
        rule: "one table per section, no duplicate keys",
    },
];

/// The language that owns a path, based on its extension.
pub fn language_for_path(file_path: &str) -> Option<&'static LanguageSpec> {
    let clean = file_path.split(['?', '#']).next().unwrap_or("");
    let base = clean.rsplit('/').next().unwrap_or(clean);
    let dot = base.rfind('.')?;
    if dot == 0 {
        return None;
    }
    let extension = &base[dot..];
    let extension = extension.to_ascii_lowercase();
    LANGUAGES
        .iter()
        .find(|language| language.extensions.contains(&extension.as_str()))
}

/// The language with this id or label, e.g. `rust` or `Rust`.
pub fn language_by_id(id: &str) -> Option<&'static LanguageSpec> {
    let key = id.trim().to_ascii_lowercase();
    LANGUAGES
        .iter()
        .find(|language| language.id == key || language.label.to_ascii_lowercase() == key)
}

/// The short block the agents read.
///
/// It stays small on purpose: the model already knows the languages, it only
/// needs to know which one this project prefers and when to switch.
pub fn language_prompt() -> String {
    let mut out = String::from("Supported languages and when to use them:\n");
    for language in LANGUAGES {
        out.push_str(&format!(
            "- {} ({}): {}. {}.\n",
            language.label,
            language.extensions.join(" "),
            language.use_for,
            language.rule
        ));
    }
    out
}

/// The rules block appended to the Planner and Coder prompts — the same
/// shape the TypeScript prompts use.
pub fn language_rules() -> String {
    format!(
        "Languages\n{}\
         - Follow the language that is already used in the files you touch.\n\
         - One file, one language. Never mix a CSS file and a JS file into one.",
        language_prompt()
    )
}

/// The full table for the `/languages` command.
pub fn language_table() -> Vec<String> {
    LANGUAGES
        .iter()
        .map(|language| {
            format!(
                "{:<12} {:<12} {:<26} {}",
                language.id,
                language.label,
                language.extensions.join(" "),
                language.use_for
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_language_has_a_unique_id() {
        for (index, language) in LANGUAGES.iter().enumerate() {
            assert!(
                !LANGUAGES[..index]
                    .iter()
                    .any(|other| other.id == language.id),
                "duplicate id {}",
                language.id
            );
        }
    }

    #[test]
    fn finds_language_by_extension() {
        assert_eq!(language_for_path("src/main.rs").unwrap().id, "rust");
        assert_eq!(language_for_path("app.tsx").unwrap().id, "typescript");
        assert_eq!(language_for_path("style.css").unwrap().id, "css");
        assert_eq!(language_for_path("docs/site.mdx").unwrap().id, "mdx");
        assert_eq!(language_for_path("script.py").unwrap().id, "python");
        assert_eq!(language_for_path("Makefile"), None);
        assert_eq!(language_for_path(".env"), None);
        assert_eq!(language_for_path("config.yaml").unwrap().id, "yaml");
    }

    #[test]
    fn finds_language_by_id_or_label() {
        assert_eq!(language_by_id("rust").unwrap().label, "Rust");
        assert_eq!(language_by_id("TypeScript").unwrap().id, "typescript");
        assert_eq!(language_by_id(" mdx ").unwrap().id, "mdx");
        assert!(language_by_id("cobol").is_none());
    }

    #[test]
    fn prompt_lists_every_language() {
        let prompt = language_prompt();
        for language in LANGUAGES {
            assert!(
                prompt.contains(language.label),
                "missing {}",
                language.label
            );
        }
    }
}
