# Veronica Code - Fish Completion
# Place in ~/.config/fish/completions/vero.fish

# The tool answers to three names: vero, veronica, and veronika.
for veronica_command in vero veronica veronika
    complete -c $veronica_command -f
    complete -c $veronica_command -s c -l config -d "Config file path" -F
    complete -c $veronica_command -l provider -d "API provider" -xa "openrouter openai openai-compatible"
    complete -c $veronica_command -l model -d "Model to use"
    complete -c $veronica_command -s w -l workspace -d "Workspace root" -F
    complete -c $veronica_command -l allow-host -d "Trust an API endpoint host" -r
    complete -c $veronica_command -l allow-insecure-endpoint -d "Allow a plain HTTP endpoint"
    complete -c $veronica_command -l check -d "Validate configuration and exit"
    complete -c $veronica_command -l list-models -d "List the provider's models and exit"
    complete -c $veronica_command -l debug -d "Enable debug logging"
    complete -c $veronica_command -s h -l help -d "Show help"
    complete -c $veronica_command -s V -l version -d "Show version"
end
