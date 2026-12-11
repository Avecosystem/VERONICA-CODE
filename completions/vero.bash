# Veronica Code - Bash Completion
# Source this file or place it in ~/.local/share/bash-completion/completions/

_veronica_code_completions() {
    local cur prev opts
    COMPREPLY=()
    cur="${COMP_WORDS[COMP_CWORD]}"
    prev="${COMP_WORDS[COMP_CWORD-1]}"

    opts="--config --provider --model --workspace --check --debug --help --version"

    case "${prev}" in
        --config|--workspace)
            COMPREPLY=( $(compgen -f "${cur}") )
            return 0
            ;;
        --provider)
            COMPREPLY=( $(compgen -W "openrouter openai openai-compatible" -- "${cur}") )
            return 0
            ;;
        --model)
            COMPREPLY=( $(compgen -W "openai/gpt-4o-mini openai/gpt-4o anthropic/claude-sonnet-4 google/gemini-2.5-pro" -- "${cur}") )
            return 0
            ;;
    esac

    if [[ ${cur} == -* ]]; then
        COMPREPLY=( $(compgen -W "${opts}" -- "${cur}") )
    fi
}

complete -F _veronica_code_completions vero
