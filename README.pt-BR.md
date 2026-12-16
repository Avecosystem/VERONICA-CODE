<p align="center">
  <b>Português (Brasil)</b> · <a href="README.md">English</a>
</p>

> This is a translation of the English README. The English version is the
> source of truth. If a command and a paragraph disagree, run the command.
>
> Also available in: <a href="README.zh-CN.md">简体中文</a> · <a href="README.bn.md">বাংলা</a>

<hr>
<h1 align="center">Veronica Code</h1>

<p align="center">
  <b>Agente de programação com IA para terminal · Planner → Coder → Reviewer → Executor</b><br />
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

<hr>

Veronica Code é um agente de programação para terminal com um pipeline linear rigoroso e uma
etapa de aprovação humana antes de cada alteração.

- **Planner → Coder → Reviewer → Executor.** Uma pergunta é respondida pelo
  Planner e encerra ali. Uma solicitação de desenvolvimento faz uma pergunta rápida, e então o
  Planner grava um arquivo de plano em Markdown em `.veronica/plans/`.
- **O arquivo de plano orienta o trabalho.** O Coder deve ler o arquivo de plano antes
  da primeira escrita e executa todas as tarefas contidas nele; o Reviewer verifica o resultado
  em relação ao arquivo; o Executor executa seu comando de verificação e corrige
  as falhas. O app atualiza as caixas de seleção e o progresso do arquivo à medida que as etapas são concluídas.
- **Nada muda sem o seu `y`.** Cada escrita de código, comando e chamada MCP
  abre primeiro uma caixa de diálogo de aprovação. O arquivo de plano é um artefato
  gerado pelo app e é gravado sem diálogo.
- **Um workspace, qualquer API.** Os agentes só podem acessar a pasta de inicialização. Qualquer
  API compatível com OpenAI, da Anthropic ou do Gemini funciona; a chave permanece local.

## Instalação

Requer **Node.js 18 ou superior** (20+ recomendado) e `git`. Verifique com
`node --version`. O pacote npm ainda não foi publicado, portanto instale a partir do código-fonte;
os comandos abaixo compilam o app e vinculam o único comando `veronica` ao
seu `PATH`.

### macOS — Apple Silicon (arm64)

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git ~/veronica-code
cd ~/veronica-code
./install.sh
```

### macOS — Intel (x86_64)

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git ~/veronica-code
cd ~/veronica-code
./install.sh
```

A instalação a partir do código-fonte é a mesma no Apple Silicon e no Intel — nada pré-compilado é
baixado.

### Windows (PowerShell)

```powershell
git clone https://github.com/Avecosystem/VERONICA-CODE.git "$HOME\veronica-code"
Set-Location "$HOME\veronica-code"
npm install
npm run setup
```

No Git Bash, MSYS ou WSL, você pode executar `./install.sh` em vez disso.

### Linux (x64 ou arm64)

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git ~/veronica-code
cd ~/veronica-code
./install.sh
```

`./install.sh` executa `npm install`, compila o projeto e executa `npm link`.
`npm run setup` realiza as etapas de compilação e vinculação — execute `npm install` primeiro. Verifique
a instalação com `veronica --version` e `veronica --help`.

## Primeira execução

```bash
cd ~/my-project
veronica
```

1. Adicione uma chave com `/api` (qualquer provedor ou endpoint) ou execute `/setup`.
2. Digite uma tarefa, por exemplo `build a landing page for a coffee shop`.
3. Responda à única pergunta do Planner. O plano é salvo em
   `.veronica/plans/`; o Coder propõe arquivos um a um — pressione `y` ou `n`.
4. O Reviewer verifica o plano e o Executor executa o comando de verificação.

A linha na parte inferior, acima do prompt, sempre mostra o modo real, a API, o modelo e a
pasta, por exemplo:

```text
Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash
```

Substituições de ambiente: `VERONICA_API_KEY`, `VERONICA_BASE_URL`,
`VERONICA_MODEL`, `VERONICA_PROVIDER`, `VERONICA_API_STYLE`,
`VERONICA_AUTH_STYLE`, `VERONICA_ALLOW_HOST`.

## Arquivos de plano

Toda solicitação de build cria um plano Markdown simples dentro do workspace:

```text
.veronica/plans/<UTC-timestamp>-<slug>.md
```

O arquivo contém o objetivo, uma lista de verificação de tarefas (arquivo, ação, detalhe), o
comando de verificação, uma lista de progresso por etapa e notas opcionais. O Coder deve
`read_file` antes da primeira escrita, e o Reviewer e o Executor também recebem o caminho
dele. Ele é escrito para que pessoas e agentes possam lê-lo livremente — não há um
template rígido e o app nunca o interpreta de volta.

## Chaves e modos

| Tecla | Ação |
| --- | --- |
| `Enter` | Enviar o prompt |
| `Shift+Tab` | Alternar o modo: **Build** (pipeline completo) → **Asking** (somente resposta) → **Talking** (chat com o Planner, sem escritas) |
| `Ctrl+P` ou `/` | Abrir a paleta de comandos |
| `y` / `n` | Aprovar ou negar uma escrita de arquivo, comando ou chamada MCP pendente |
| `Esc` | Fechar a paleta/seletor ou negar uma aprovação |
| `Ctrl+G` | Focar a barra lateral |
| `Ctrl+C` | Cancelar o pipeline em execução; pressione novamente quando ocioso para sair |
| `↑` / `↓`, roda do mouse, `PageUp` / `PageDown` | Rolar a transcrição |

## Comandos de barra

Digite `/` ou pressione `Ctrl+P` para navegar pelos comandos com suas descrições.

| Grupo | Comando | O que faz |
| --- | --- | --- |
| **Sessão** | `/help` | Listar todos os comandos |
| | `/skills` | Abrir a paleta de comandos |
| | `/status` | Mostrar provedor, modelo, endpoint e pasta |
| | `/doctor` | Diagnosticar configuração e conexão |
| | `/context` | Estimar o uso do contexto da sessão |
| | `/history` | Mostrar prompts recentes |
| | `/clear` | Limpar a transcrição |
| | `/quit` | Sair do Veronica Code |
| | `/version` | Mostrar versão e ambiente de execução |
| | `/setup` | Abrir o assistente de configuração |
| **Provedor** | `/providers` | Listar predefinições de provedor compatíveis |
| | `/provider <id\|url> [style] [auth]` | Alternar provedor, endpoint ou formato de comunicação |
| | `/endpoint [url]` | Mostrar ou definir o endpoint da API |
| | `/models` | Pesquisar no catálogo de modelos e selecionar um |
| | `/use <number\|id>` | Alternar para um modelo do catálogo |
| | `/model [id]` | Alterar o modelo |
| | `/key` | Definir a chave da API (armazenada localmente, nunca exibida) |
| | `/api [provider\|url]` | Definir a chave; um modelo é selecionado para você |
| | `/save` | Salvar provedor, endpoint e modelo localmente |
| | `/allowhost <host>` | Confiar em um host para receber a chave |
| **Espaço de trabalho** | `/workspace [path]` | Mostrar ou alternar a pasta de trabalho |
| | `/files [dir]` | Listar arquivos do espaço de trabalho |
| | `/read <path>` | Mostrar um arquivo no espaço de trabalho |
| | `/diff` | Mostrar alterações não commitadas (git somente leitura) |
| | `/git <args>` | Executar um comando git somente leitura |
| | `/run [command]` | Executar o projeto localmente e exibir seu endereço |
| | `/stop` | Parar a pré-visualização local |
| | `/test` | Executar o comando de teste do projeto após aprovação |
| **Agentes** | `/plan <task>` | Executar apenas o Planner — sem gravações de código |
| | `/ask <question>` | Fazer uma pergunta ao modelo — sem ferramentas |
| | `/review [task]` | Executar o Reviewer no espaço de trabalho |
| | `/explain <path>` | Explicar um arquivo |
| | `/languages` | Listar os idiomas que os agentes podem escrever |
| | `/lang <id\|auto>` | Fixar o idioma para o próximo trabalho |
| | `/translate-readme [language]` | Traduzir o README do espaço de trabalho |
| | `/skill new\|install\|list\|remove` | Gerenciar suas próprias skills |
| | `/mcp [list\|add\|remove\|tools]` | Gerenciar servidores MCP |
| **Criar skills** | `/web <what the site is>` | Criar um site responsivo em HTML/CSS/JS |
| | `/site <what the site is>` | Alias de `/web` |
| | `/app <what the app does>` | Criar um aplicativo web funcional |
| | `/uiux <what to improve>` | Auditar e melhorar a UI/UX |
| | `/integrate <api and goal>` | Conectar uma API externa com segurança |
| | `/fix <what is broken>` | Reproduzir e corrigir um bug |
| | `/init` | Analisar o projeto e escrever `AGENTS.md` |

## Opções da CLI

| Opção | O que faz |
| --- | --- |
| `veronica [options]` | Inicia a TUI na pasta atual |
| `--workspace <dir>` | Pasta que os agentes podem modificar (padrão: pasta atual) |
| `--provider <id>` / `--base-url <url>` / `--model <id>` | Escolhe o provedor, o endpoint e o modelo |
| `--api-style openai\|anthropic\|gemini` / `--auth-style bearer\|x-api-key\|api-key\|query` | Define o formato de transmissão e o estilo das credenciais |
| `--allow-host <host>` / `--save` | Confia em um host / persiste as opções acima |
| `--configure` / `--check` | Salva as configurações sem interface / valida a configuração e a conexão |
| `--list-providers` / `--list-models` | Exibe as predefinições de provedores / o catálogo de modelos |
| `--install-launcher` / `--remove-launcher` | Adiciona ou remove o inicializador do Spotlight do macOS |
| `--version` / `--help` | Exibe a versão / a ajuda completa |

Execute `veronica --help` para ver a lista completa de opções.

## Segurança

- **Aprovação obrigatória:** gravações de arquivos, comandos de shell e chamadas MCP aguardam `y`.
  Recusar um arquivo ou comando uma vez significa que ele não será solicitado novamente naquela execução.
- **Limite do espaço de trabalho:** os caminhos são resolvidos dentro da pasta de inicialização; `..`,
  links simbólicos que escapam e arquivos sensíveis (`.env`, `*.pem`, `*.key`, `.ssh/…`)
  são recusados.
- **Comandos seguros:** os comandos são executados sem shell, com base em uma lista de permitidos;
  processos filhos recebem um ambiente filtrado sem sua chave de API.
- **Pipeline linear:** as etapas nunca retrocedem. Somente o Coder — e o Executor durante uma
  rodada de reparo — podem escrever código, sempre por meio do prompt.
- **Chave local:** armazenada com permissões exclusivas do proprietário e nunca impressa ou registrada em logs.

Consulte [SECURITY.md](SECURITY.md) para ver o modelo completo.

## Desenvolvimento

```bash
npm install
npm run build          # compile TypeScript to dist/
npm test               # build + unit tests
npm run typecheck      # tsc --noEmit
npm run verify         # build + Python docs/safety/plan-file gate
npm run selftest       # live check against the configured provider
npm run skills:sync    # regenerate skills/ from src/ui/skillPacks.ts
npm run skills:check   # fail when skills/ is out of date
npm run pty:regression # terminal regression (macOS/Linux)
```

`scripts/verify.py` verifica a cobertura de comandos do README, a presença de traduções,
as invariantes de segurança e o fluxo do arquivo de plano no aplicativo compilado. Mais notas
estão em [docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md).

## Licença

MIT — by Av Ecosystem · BABE AI.
