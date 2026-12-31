<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.da.md">Dansk</a> · <a href="README.ja.md">日本語</a> · <a href="README.pl.md">Polski</a> · <a href="README.ru.md">Русский</a> · <a href="README.bs.md">Bosanski</a> · <a href="README.ar.md">العربية</a> · <a href="README.no.md">Norsk</a> · <b>Português (Brasil)</b> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.uk.md">Українська</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.vi.md">Tiếng Việt</a>
</p>

> Esta é uma tradução do README em inglês. A versão em inglês é a fonte da
> verdade. Se um comando e um parágrafo divergirem, confie no comando.
>
> Também disponível em: <a href="README.zh-CN.md">简体中文</a> ·
> <a href="README.bn.md">বাংলা</a>

<h1 align="center">Veronica Code</h1>

<p align="center">
  <b>Agente de programação com IA para terminal · Planner → Coder → Reviewer → Executor</b><br />
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

O Veronica Code executa um pipeline rigoroso de quatro agentes no seu terminal.
O Planner transforma seu pedido em um arquivo Markdown de plano
(`.veronica/plans/`) dentro do projeto, o Coder lê esse arquivo e implementa
todas as tarefas, o Reviewer confere o resultado contra o arquivo e o Executor
roda o comando de verificação do plano e conserta falhas. Cada escrita de
arquivo, comando e chamada MCP espera o seu `y`. Qualquer API serve — OpenAI,
Anthropic, Gemini ou um endpoint privado; a chave fica nesta máquina.

## Instalação

Requer **Node.js 18 ou mais recente** (20+ recomendado) e `git`. O pacote npm
**não foi publicado** ainda, então instale a partir do repositório — um
instalador só, os mesmos comandos em todas as plataformas.

**macOS (Apple Silicon e Intel):**

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
veronica --install-launcher   # opcional: busque "veronica" no Spotlight
```

**CLI / terminal (qualquer Unix):**

```bash
curl -L -o veronica-code.zip https://github.com/Avecosystem/VERONICA-CODE/archive/refs/heads/main.zip
unzip veronica-code.zip
cd VERONICA-CODE-main
sh install.sh
veronica
```

**Windows (PowerShell ou Git Bash):**

```powershell
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
sh install.sh
veronica
```

**Linux:**

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
```

## Primeira execução

```bash
cd seu-projeto
veronica
```

1. Digite `/api` e cole sua chave de API — ela fica mascarada enquanto você
   digita, é salva localmente e nunca é impressa. Qualquer API no formato
   OpenAI, Anthropic ou Gemini funciona; `/api <url>` aponta para um endpoint
   privado.
2. Os modelos são buscados automaticamente dessa API. Escolha um com `/model`.
3. Digite uma tarefa — `build a landing page for a coffee shop` — e responda à
   única pergunta do Planner.
4. `shift+tab` troca o modo: **Build** (pipeline completo) → **Asking**
   (só resposta) → **Talking** (chat com o Planner, sem escritas).

A linha acima do prompt sempre mostra o modo, a API, o modelo e a pasta reais:

```text
Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash
```

## Comandos de barra

Digite `/` ou pressione `ctrl+p` para ver a lista completa com descrições.

**Sessão:** `/help` — lista todos os comandos · `/docs` — atualiza o README a
partir do código · `/skills` — paleta de comandos · `/status` — provedor,
modelo e pasta · `/doctor` — diagnostica configuração e conexão · `/context` —
uso de contexto da sessão · `/history` — prompts recentes · `/session [new | next | prev | <n> | rename <title> | close [n]]` — abas de sessão (cada aba guarda a sua conversa) · `/clear` — limpa o
transcript · `/quit` — sai · `/version` — versão e runtime ·
`/update` — procura uma versão nova e mostra como instalar ·
`/skill new <name> | install <path|url> | list | remove <name>` — suas skills

**API e modelo:** `/providers` — presets de provedor · `/provider <id|url>` —
troca provedor/endpoint · `/endpoint [url]` — endpoint · `/models` — escolhe do
catálogo · `/use <number|id>` — modelo do catálogo · `/model [id]` — troca o
modelo · `/key` — chave da API (local, nunca impressa) · `/setup` — assistente
de configuração · `/api [provider|url]` — define a chave; o modelo é escolhido
para você · `/save` — salva as configurações · `/allowhost <host>` — autoriza
um host

**Workspace e arquivos:** `/workspace [path]` — mostra ou troca a pasta ·
`/files [dir]` — lista arquivos · `/read <path>` — mostra um arquivo ·
`/diff` — mudanças não commitadas · `/git <args>` — git somente leitura ·
`/run [command]` — roda o projeto localmente · `/stop` — para a prévia ·
`/test` — comando de teste (após aprovação) · `/translate-readme [language]` —
traduz o README do workspace

**Agentes:** `/plan <task>` — só o Planner · `/ask <question>` — faz uma
pergunta · `/review [task]` — Reviewer · `/explain <path>` — explica um arquivo ·
`/languages` — lista de linguagens · `/lang <id|auto>` — escolhe a linguagem ·
`/mcp [list | add <name> <command> | remove <name> | tools <name>]` — servidores MCP

**Skills de build:** `/web <idea>` · `/site <idea>` (igual ao /web) ·
`/app <idea>` · `/uiux <focus>` · `/integrate <api>` · `/fix <bug>` ·
`/init` (AGENTS.md) · `/browser-automation <task>` · `/persistent-memory <task>` ·
`/scientific-research <task>` · `/diagram-design <task>` · `/cybersecurity-analysis <task>` ·
`/harness-engineering <task>` · `/context-database <task>`

## Segurança

- **Porta de aprovação** — cada escrita, comando e chamada MCP espera o `y`.
- **Limite do workspace** — caminhos ficam dentro da pasta de lançamento;
  `.env`, `*.pem`, `*.key` e `.ssh/` são recusados.
- **Comandos seguros** — sem shell, apenas uma lista de permissões e um ambiente
  filtrado sem a sua chave.
- **Chave local** — permissão apenas do dono (0600), nunca impressa ou registrada.

Modelo completo: [SECURITY.md](SECURITY.md) · Notas:
[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md)

## Licença

MIT — by Av Ecosystem · BABE AI.