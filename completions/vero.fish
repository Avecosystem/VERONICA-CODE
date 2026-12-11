# Veronica Code - Fish Completion
# Place in ~/.config/fish/completions/vero.fish

complete -c vero -f
complete -c vero -s c -l config -d "Config file path" -F
complete -c vero -l provider -d "API provider" -xa "openrouter openai openai-compatible"
complete -c vero -l model -d "Model to use" -xa "openai/gpt-4o-mini openai/gpt-4o anthropic/claude-sonnet-4 google/gemini-2.5-pro"
complete -c vero -s w -l workspace -d "Workspace root" -F
complete -c vero -l check -d "Validate configuration and exit"
complete -c vero -l debug -d "Enable debug logging"
complete -c vero -s h -l help -d "Show help"
complete -c vero -s V -l version -d "Show version"
