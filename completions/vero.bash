# bash completion for Veronica Code
# Install: source this file, or copy it to /etc/bash_completion.d/

_veronica_code_completions() {
  local cur prev
  COMPREPLY=()
  cur="${COMP_WORDS[COMP_CWORD]}"

  case "${prev}" in
    --provider)
      COMPREPLY=( $(compgen -W "openrouter openai anthropic gemini custom" -- "${cur}") )
      return 0
      ;;
    --base-url|--workspace|--model)
      return 0
      ;;
    --allow-host)
      return 0
      ;;
  esac

  if [[ "${cur}" == -* ]]; then
    COMPREPLY=( $(compgen -W "--version --help --check --list-models --provider --base-url --model --workspace --allow-host --save --verbose" -- "${cur}") )
    return 0
  fi

  if [[ "${cur}" == / ]]; then
    COMPREPLY=( $(compgen -W "/help /status /models /use /model /provider /save /clear /quit" -- "${cur}") )
    return 0
  fi

  COMPREPLY=( $(compgen -W "vero veronica veronika" -- "${cur}") )
  return 0
}

complete -F _veronica_code_completions vero veronica veronika
