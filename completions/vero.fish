# fish completion for Veronica Code
# Install: copy to ~/.config/fish/completions/vero.fish

for cmd in vero veronica veronika
    complete -c $cmd -f
    complete -c $cmd -l version -d 'print the version'
    complete -c $cmd -l help -d 'print the help'
    complete -c $cmd -l check -d 'validate configuration and connectivity'
    complete -c $cmd -l list-models -d 'list the models the provider offers'
    complete -c $cmd -l provider -r -d 'set the provider' -a 'openrouter openai anthropic gemini custom'
    complete -c $cmd -l base-url -r -d 'set the endpoint'
    complete -c $cmd -l model -r -d 'set the model'
    complete -c $cmd -l workspace -r -d 'set the workspace directory'
    complete -c $cmd -l allow-host -r -d 'acknowledge a host'
    complete -c $cmd -l save -d 'persist the settings'
    complete -c $cmd -l verbose -d 'write a debug log'
    complete -c $cmd -a '/help' -d 'show the command list'
    complete -c $cmd -a '/status' -d 'show the current configuration'
    complete -c $cmd -a '/models' -d 'fetch the model catalogue'
    complete -c $cmd -a '/use' -d 'switch to a model'
    complete -c $cmd -a '/model' -d 'set the model directly'
    complete -c $cmd -a '/provider' -d 'switch provider'
    complete -c $cmd -a '/save' -d 'save the settings locally'
    complete -c $cmd -a '/clear' -d 'clear the output pane'
    complete -c $cmd -a '/quit' -d 'leave Veronica Code'
end
