<p align="center">
  <b>Português (Brasil)</b> · <a href="README.md">English</a>
</p>

> This is a translation of the English README. The English version is the
> source of truth. If a command and a paragraph disagree, run the command.
>
> Also available in: <a href="README.zh-CN.md">简体中文</a> · <a href="README.bn.md">বাংলা</a>

<hr>
<p align="center">
  <h1>Veronica Code</h1>
  <b>Agente de codificação com IA no terminal · Planner → Coder → Reviewer → Executor</b>
</p>

<p align="center">
  <a href="#o-que-é-o-veronica-code">Visão geral</a> •
  <a href="#o-pipeline-de-quatro-agentes">Pipeline</a> •
  <a href="#o-gate-de-aprovação-humana">Segurança</a> •
  <a href="#instalação">Instalação</a> •
  <a href="#primeira-execução">Configuração inicial</a> •
  <a href="#usando-o-veronica-code">Uso</a> •
  <a href="#provedores-e-modelos">Provedores</a> •
  <a href="#opções-de-linha-de-comando">Opções</a> •
  <a href="#configuração">Configuração</a> •
  <a href="#desenvolvimento">Desenvolvimento</a> •
  <a href="#folha-de-referência-rápida">Folha de referência</a>
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

<hr>

## 1. O que é o Veronica Code?

Veronica Code é um assistente de codificação com IA **somente no terminal**. Ele roda no seu shell, no
macOS, Linux e Windows, e faz exatamente uma coisa: pegar uma tarefa de codificação e
movê-la por um pipeline fixo de quatro agentes com um portão de aprovação humana diante
de cada alteração.

- **Sem site. Sem aplicativo web. Sem aplicativo desktop. Sem runtime extra.** Um processo Node.js,
  um ponto de entrada semelhante a um binário, um terminal.
- **Qualquer API.** OpenRouter, OpenAI, Anthropic, Google Gemini — ou qualquer endpoint
  que fale o formato chat-completions da OpenAI (Ollama, LM Studio, vLLM,
  Together, Groq, seu próprio gateway).
- **Qualquer modelo.** O catálogo de modelos do próprio provedor é buscado em tempo de execução, então
  você nunca fica preso a um único modelo.
- **Nada acontece sem você.** Os agentes podem ler, planejar e revisar livremente.
  Escrever um arquivo ou executar um comando exige um `y` explícito no terminal.

> **A versão anterior.** `v0.1.0` foi uma implementação em Rust da mesma ideia.
> Ela continua disponível na branch [`rust-v0.1.0`](https://github.com/Avecosystem/VERONICA-CODE/tree/rust-v0.1.0)
> e na [página de lançamento v0.1.0](https://github.com/Avecosystem/VERONICA-CODE/releases/tag/v0.1.0).
> A branch `main` atual é a reescrita em Node.js + TypeScript.

## 2. O pipeline de quatro agentes

```
        ┌──────────┐   ┌─────────┐   ┌──────────┐   ┌──────────┐
task →  │ Planner  │ → │  Coder  │ → │ Reviewer │ → │ Executor │
        └──────────┘   └─────────┘   └──────────┘   └──────────┘
            plan       file edits      critique     safe commands
```

O pipeline é uma **máquina de estados linear estrita**. Não há transição para trás: o Reviewer não pode devolver o trabalho ao Coder, e o Executor não pode replanejar. Se uma etapa falhar, a execução para e diz o porquê.

| Agente | Pode fazer | **Não** pode fazer |
| --- | --- | --- |
| **Planner** | listar diretórios, ler arquivos, produzir um plano ordenado | escrever arquivos, executar comandos |
| **Coder** | ler arquivos, propor escritas em arquivos (cada uma precisa de aprovação) | executar comandos |
| **Reviewer** | ler arquivos, relatar bugs e casos de borda | escrever arquivos, executar comandos |
| **Executor** | ler arquivos, propor comandos de verificação (cada um precisa de aprovação) | escrever arquivos |

Dentro de uma etapa, o agente pode usar ferramentas por um número limitado de turnos, de modo que um modelo confuso não possa entrar em loop para sempre.

### O Planner é a porta de entrada: apenas trabalho real percorre o pipeline

Antes que qualquer coisa aconteça, o Planner lê sua mensagem e decide que tipo de solicitação é. Ele responde no mesmo turno, então não há chamada extra:

| Intenção | O que você enviou | O que acontece |
| --- | --- | --- |
| `answer` | uma pergunta, uma saudação, "explique isso" | o **Planner responde** e a execução termina — o Coder, Reviewer e Executor são marcados como *skipped* |
| `clarify` | algo vago demais para planejar ("faça algo") | o Planner faz **uma** pergunta curta e para |
| `build` | "crie um site", "corrija este bug", "adicione um teste" | o pipeline completo é executado: planejar → codificar → revisar → verificar |

Assim, uma mensagem normal custa **uma** chamada de modelo em vez de quatro, e o trabalho que você solicitou nunca é misturado com três agentes repetindo "por favor, descreva a tarefa" de volta para você.

```
you        hi
· planner started
│ planner  This is a greeting, not a task.
│ planner  Hi! I can build a BMW website for you — tell me which model and I will plan it.
✓ planner finished: answered — no code change needed
· coder skipped — not needed for this request
· reviewer skipped — not needed for this request
· executor skipped — not needed for this request
✓ Answered by the Planner. Files changed: none. Verification commands run: 0.
```

Para uma solicitação de build, o Planner também entrega um **plano estruturado** — o objetivo, uma etapa numerada por arquivo e o comando que prova que funciona. Esse plano é o que o Coder implementa e o que o Executor verifica, então o plano e o código não podem divergir.

O primeiro turno do Planner tem um prazo mais curto do que o restante do pipeline (60 segundos, uma nova tentativa): um provedor que não consegue ler uma mensagem tão rápido está sobrecarregado ou lento demais para ser útil, e você recebe um erro legível em vez de minutos de silêncio. `/model` abre o catálogo se você quiser um modelo mais rápido.

## 3. O gate de aprovação humana

O gate de aprovação é o produto. Todo o resto é conveniência.

```
╭─ APPROVAL REQUIRED · FILE CHANGE ───────────────────────────────╮
│ Create src/example.ts                                          │
│ The Coder agent proposes this change.                           │
│ path: src/example.ts                                            │
│ │ export function example() {                                   │
│ │   return 42;                                                  │
│ [y] approve   [n] deny                                          │
╰──────────────────────────────────────────────────────────────────╯
```

- **Escritas de arquivos** são propostas, visualizadas e só então escritas — de forma atômica
  (arquivo temporário + rename), para que uma execução interrompida não possa deixar metade de um arquivo.
- **Comandos** são verificados em uma lista de permissões *antes* de você ser consultado, e
  são executados **sem shell**.
- Negar uma proposta não quebra o pipeline: o agente é informado de que foi negada e continua.

### Defesa em profundidade

| Camada | O que ela impede |
| --- | --- |
| Contenção no workspace | travessia com `../`, caminhos absolutos fora da raiz, symlinks que escapam |
| Recusa de arquivos sensíveis | `.env`, `*.pem`, `*.key`, `.ssh/`, `.aws/`, arquivos de conta de serviço — nunca lidos, escritos ou mostrados ao modelo |
| Lista de permissões de comandos | `rm`, `curl`, `sudo`, `npm install`, `git push`, metacaracteres de shell, `..` nos argumentos |
| Execução sem shell | os comandos são iniciados diretamente, então encadeamento e redirecionamento não existem |
| Filtragem de ambiente | processos filhos recebem uma pequena lista de permissões; chaves de API nunca são herdadas |
| Confiança no endpoint | a credencial só vai para um provedor integrado, um endereço loopback ou um host que você reconheceu |
| Recusa de redirecionamento | o cliente HTTP nunca segue um redirecionamento, então um host confiável não pode desviar a chave para outro lugar |
| Nova tentativa com backoff | limites de taxa e erros transitórios de rede não derrubam a CLI |

Consulte [SECURITY.md](SECURITY.md) para o modelo completo.

## 4. Instalação

### A partir do npm (qualquer plataforma)

> **O pacote npm ainda não foi publicado.** `npm install -g veronica-code` falha hoje — o registro não tem esse pacote. Assim que um token do npm for configurado, o job de release o publica. Até lá, use um dos dois jeitos abaixo:

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh          # instala os comandos globalmente (macOS / Linux / Windows)
./install.sh --check  # verifica o checkout sem instalar
```

O instalador instala um único comando — `veronica` — e instala as completion para `bash` e `fish`.

### A partir do código-fonte

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
npm install
npm run setup       # builds and links `veronica` globally
```

`npm run setup` executa `npm run build` e `npm link`. Depois disso, `veronica` funciona
em qualquer lugar no seu `PATH`.

### Requisitos

- **Node.js 18 ou mais recente** (20+ recomendado). Verifique com `node --version`.
- Nada mais. Sem Python, sem Docker, sem virtualenv.

### Notas sobre plataformas

| Plataforma | Notas |
| --- | --- |
| **macOS** | Use `chmod +x` no launcher se você o copiou manualmente. Downloads não assinados podem precisar de `xattr -d com.apple.quarantine /usr/local/bin/veronica`. |
| **Linux** | O launcher é um script `#!/usr/bin/env node`; mantenha o bit executável. |
| **Windows** | `npm install -g` funciona no CMD, PowerShell e Git Bash. O launcher é `veronica.cmd`. |

### Abrindo pelo Spotlight (macOS)

No macOS você pode instalar um pequeno bundle `.app` que abre a ferramenta no Terminal:

```bash
veronica --install-launcher     # escreve ~/Applications/Veronica Code.app
veronica --remove-launcher      # remove de novo
```

Depois disso o **Spotlight encontra**: pressione <kbd>⌘</kbd><kbd>Space</kbd>, digite
`veronica`, pressione <kbd>Enter</kbd> — e a caixa de boas-vindas aparece, com a pergunta de pasta numa faixa logo abaixo. O bundle
não guarda nenhuma chave nem configuração; ele apenas chama o `veronica` que você
já instalou, então removê-lo não muda mais nada.

O launcher é **opcional**. Nada é escrito na sua máquina até você rodar
`--install-launcher`, e a flag só existe no macOS — no Linux e no Windows ela
mostra uma mensagem curta e sai sem fazer nada.

## 5. Primeira execução

### Onde devo trabalhar?

Se você iniciar `veronica` sem `--workspace`, o app pergunta em qual pasta os
agentes podem atuar — mas **a pergunta nunca toma a tela inteira**. A caixa de
boas-vindas aparece primeiro, com o mascote e o letreiro grande, e a pergunta
fica numa faixa logo abaixo dela:

```
╭──────────────────────────────────────────────────────────────────────────────╮
│                                      /                                       │
│                                                                              │
│ █   █ █████ ████   ███  █   █ █████  ████  ███       ████  ███  ████  █████  │
│ █   █ █     █   █ █   █ ██  █   █   █     █   █     █     █   █ █   █ █      │
│ █   █ ████  ████  █   █ █ █ █   █   █     █   █     █     █   █ █   █ ████   │
│  █ █  █     █  █  █   █ █  ██   █   █     █████     █     █   █ █   █ █      │
│   █   █████ █   █  ███  █   █ █████  ████ █   █      ████  ███  ████  █████  │
│                                                                              │
│ API NVIDIA NIM  ·  Model minimaxai/minimax-m3.1-flash  ·  Mode Build         │
│ by Av Ecosystem .. BABE AI · Planner → Coder → Reviewer → Executor · v0.1.0  │
╰──────────────────────────────────────────────────────────────────────────────╯
╭──────────────────────────────────────────────────────────────────────────────╮
│ Where should I work?                                                         │
│ ❯ 1. Use this folder                                                         │
│      /Users/you/project                                                      │
│   2. I will give you the path                                                │
│      type or paste a folder, then press enter                                │
│ ↑↓ choose · enter select · esc keep the current folder                       │
╰──────────────────────────────────────────────────────────────────────────────╯
```

Escolha **1** para trabalhar na pasta de onde você iniciou. Escolha **2** para digitar um
caminho (uma pasta inexistente é criada após uma confirmação). A pasta escolhida é
mostrada na barra superior, no rodapé **e no cartão do prompt**, então a caixa de entrada
sempre indica em qual pasta a próxima tarefa atuará. Alterne depois com
`/workspace`, ou passe `--workspace <dir>` para pular a pergunta completamente.

A faixa cede linhas antes da caixa: ela encolhe até o menor tamanho em que ainda
dá para responder, e a caixa de boas-vindas guarda as vinte linhas de que precisa
para o mascote e o letreiro em tamanho cheio.

**Nada é criado nas suas costas.** O Veronica Code nunca escolhe uma pasta por
você e nunca escreve em uma por conta própria. Cada arquivo novo espera pela
janela de aprovação — e o mesmo vale para cada **pasta nova** que vem junto: a
janela diz o nome da pasta que vai criar, para você ver a mudança inteira antes
de dizer sim. O aplicativo não tem lugar preferido e nunca procura
`~/Desktop` sozinho; deixe o trabalho onde você quiser, dentro do seu próprio
dispositivo.

Inicie a ferramenta e a **caixa de boas-vindas** aparece — um quadro arredondado no
estilo das outras CLIs de programação. Dentro dela o mascote fica de pé ao lado,
a barra `/` fica no meio, o logotipo `VERONICA CODE` é desenhado abaixo dela em
**cor cheia** (cada coluna da arte passa pelo arco-íris, do rosa ao laranja,
âmbar, verde, ciano e azul até o violeta) e os fatos pequenos — a API, o modelo
e o modo — ficam no fundo da caixa. O cabeçalho fica acima e o cartão do prompt
abaixo, então a tela se lê como um todo só:

```
╭────────────────────────────────────────────────────────────────────────────────────────╮
│                                      /                                        ▄▀▀▀▀▄   │
│                                                                              ▄▀▀▀▀▀▀▄  │
│ █   █ █████ ████   ███  █   █ █████  ████  ███       ████  ███  ████  █████  ▀▀▀▀▀▀▀▀  │
│ █   █ █     █   █ █   █ ██  █   █   █     █   █     █     █   █ █   █ █      ▀▀▀▀▀▀▀▀  │
│ █   █ ████  ████  █   █ █ █ █   █   █     █   █     █     █   █ █   █ ████  ▀▀▀▀▀▀▀▀▀▀ │
│  █ █  █     █  █  █   █ █  ██   █   █     █████     █     █   █ █   █ █     ▀▀▀▀▀▀▀▀▀▀ │
│   █   █████ █   █  ███  █   █ █████  ████ █   █      ████  ███  ████  █████ ▄▀▀▀▀▀▀▀▀▄ │
│                                                                             ▀▀▀▀▀▀▀▀▀▀ │
│                                                                              ▀▀▀▀▀▀▀▀  │
│                                                                              ▄▀▀▀▀▀▀▄  │
│                                                                              ▀▀▀▀▀▀▀▀  │
│                                                                             ▄▀▀▀▀▀▀▀▀▄ │
│                                                                             ▀▀▀▀▀▀▀▀▀▀ │
│                                                                             ▀▀▀▀▀▀▀▀▀▀ │
│                                                                             ▀▀▀▀▀▀▀▀▀▀ │
│ API NVIDIA NIM  ·  Model minimaxai/minimax-m3.1-flash  ·  Mode Build         ▀▀▀▀▀▀▀▀  │
│ MiniMax M3.1 · 1M ctx                                                        ▀▀▀▀▀▀▀▀  │
│ by Av Ecosystem .. BABE AI · Planner → Coder → Reviewer → Executor · v0.1.0   ▀▀▀▀▀▀   │
╰────────────────────────────────────────────────────────────────────────────────────────╯
  ❯  Describe a task, or type / for the command palette
  Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash · MiniMax M3.1 (…
```

O mascote é a arte de `assets/veronica-mascot.png`. Um terminal não mostra PNG,
então a imagem é reduzida a **meios blocos** — uma célula de caractere carrega
dois pixels, o de cima na cor de primeiro plano e o de baixo na cor de fundo. A
conversão acontece num script versionado
(`node scripts/render-mascot.mjs assets/veronica-mascot.png 10`), nunca em
tempo de execução: o PNG de 2,3 MB fica fora do pacote npm e só a grade gerada
e pequena é publicada.

A caixa **se adapta ao terminal em vez de quebrar**. O mascote é o primeiro a
sair (é a parte mais alta), depois a nota do modelo, depois o crédito e por
fim a linha de informações; o logotipo grande é a última coisa a ser dispensada
— ele é largo num terminal largo, empilhado em duas palavras num terminal médio
e vira um nome colorido num terminal estreito. Nada nunca quebra em duas
linhas, porque uma linha quebrada empurraria o cartão do prompt para fora da
tela.

Não há **nenhum assistente bloqueante**. Digite `/api`, cole a chave e a ferramenta
escolhe um modelo para você — depois abre o catálogo da sua API para você poder escolher
outro:

```
/api
└─ Paste your API key. It is masked while you type, stored locally and never printed.
   ▌ API key for NVIDIA NIM: ••••••••••••••••••••••••••
   ✓ This key belongs to NVIDIA NIM — the app switched to it.
   ✓ API key stored locally (never printed).
   ✓ Model chosen for you: minimaxai/minimax-m3.1-flash
   · 33 model(s) available — search and pick one below, or press esc to keep this one.
╭────────────────────────────────────────────────────────────────────────────╮
│ models NVIDIA NIM  33 total                                                  │
│ search gpt▌                                                                  │
│ ❯ minimaxai/minimax-m3.1-flash             256k                              │
╰────────────────────────────────────────────────────────────────────────────╯
```

A própria chave diz qual API a emitiu — `nvapi-…` é NVIDIA NIM, `sk-or-v1-…` é
OpenRouter, `sk-ant-…` é Anthropic, `hf_…` é Hugging Face. O Veronica Code lê
esse prefixo **na sua própria máquina** e se aponta para a API correspondente,
então os modelos que você vê e o nome no cabeçalho pertencem à API que emitiu
sua chave. Uma chave que não diz de onde veio nunca é adivinhada — o app
pergunta (veja [A API é lida da chave](#a-api-é-lida-da-chave)).

O cabeçalho mantém a mesma marca do banner: o nome é escrito no **arco-íris**,
no tamanho do cabeçalho, e a linha abaixo dele nomeia a API que está mesmo em
uso.

A chave é armazenada no diretório de configuração nativo da plataforma com **permissões
somente para o proprietário (0600)**. Ela nunca é impressa, nunca é registrada em log e
nunca é enviada para um host que você não reconheceu.

Quer a versão guiada? `/setup` abre o assistente completo — provedor,
chave, endpoint, modelo e um teste de conexão antes que qualquer coisa seja armazenada.

| Primeira execução | O que digitar |
| --- | --- |
| A forma rápida (recomendado) | `/api` → cole a chave → o modelo é escolhido para você |
| Um provedor específico | `/api anthropic` → cole a chave → o modelo é escolhido para você |
| O assistente guiado | `/setup` → provedor → chave → endpoint → modelo → teste |

Altere o modelo quando quiser: `/models` abre o catálogo da sua API
com um campo de busca, `/use 3` escolhe um pelo número, `/model <id>` define
diretamente.

### O seletor de modelo

`/models` (e `/model` sem argumento) abre o catálogo da API
configurada no momento:

- o título mostra **o nome da API e o número total de modelos**;
- digitar filtra a lista — a contagem de correspondências é mostrada ao lado do total;
- `↑` / `↓` movem, `Enter` seleciona, `Esc` fecha o seletor e mantém o
  modelo atual;
- o modelo escolhido é gravado no arquivo de configuração, então a próxima sessão começa
  com ele.

O cartão abaixo da entrada sempre mostra a **API real**, o **modelo realmente enviado**
e a **pasta em que a tarefa atuará** — `Build · project ·
openai/gpt-4o-mini · OpenRouter`. Para um endpoint que não é de um provedor conhecido,
o host dele é mostrado em vez disso: `Build · project · my-model · api.example.com`.

## 6. Usando o Veronica Code

A TUI é uma única tela com quatro faixas e um prompt flutuante:

```
▌ VERONICA CODE │ Build                                                      ● idle
OpenRouter · openai/gpt-4o-mini                                 /private/your/project
● planner 0.0s › ● coder 1.4s › ○ reviewer › ○ executor
coder │ wrote src/index.ts — 42 lines
· ✓ planner finished: create the landing page
· ⚠ approval requested: Create index.html
╭────────────────────────────────────────────────────────────────────────────╮
│ ▲ APPROVAL REQUIRED · FILE CHANGE                                           │
│ Create index.html                                                            │
│ The Coder agent proposes this change.                                       │
│ path: index.html                                                             │
│ │ <!doctype html>                                                            │
│ [y] approve [n] deny · Esc denies                                           │
╰────────────────────────────────────────────────────────────────────────────╯
  ❯ Describe a task, or type / for the command palette
  Build · openai/gpt-4o-mini · OpenRouter
                                              enter sends · shift+tab mode · ctrl+p commands
/private/your/project                                                     veronica-code v0.1.0
```

- **Barra superior** — nome, modo, status ao vivo, API, modelo e o workspace.
- **Faixa do pipeline** — `Planner › Coder › Reviewer › Executor`, a etapa ativa
  gira e as concluídas ficam verdes. A segunda linha mostra a **atividade ao
  vivo da etapa em execução**, para que o trabalho dos agentes fique
  visível sem precisar rolar a tela.
- **Transcrição** — cada linha é marcada com sua origem (`you`, `planner`,
  `tool`, `▲` para uma aprovação, `✓` para um sucesso). Uma resposta longa é mostrada
  linha por linha e o painel mantém o final visível. Cada escrita de arquivo é impressa
  com seu **caminho absoluto** e o resumo final repete a lista, para que um
  arquivo criado sempre possa ser encontrado.
- **Cartão do prompt** — a entrada com sua barra de destaque laranja, além do modo, da
  pasta, do modelo e do nome da API.
- **Dicas e rodapé** — as teclas para o estado atual, o workspace e a versão.
- **Barra lateral** (apenas em terminais largos) — sessão, pipeline, contexto, os arquivos
  alterados pela execução e o provedor.

O layout é medido antes de ser desenhado, para que o cartão do prompt e a caixa de diálogo de aprovação nunca sejam empurrados para fora da parte inferior do terminal. Cada faixa corta seu texto na largura disponível em vez de quebrá-lo, e a tela de abertura se adapta: um banner grande em uma tela larga, as duas palavras empilhadas no meio e o nome simples em uma tela estreita.

### Modos

| Modo | O que acontece |
| --- | --- |
| **Build** | o pipeline completo: planejar → codificar → revisar → executar os testes — mas apenas para uma solicitação que realmente pede trabalho; uma pergunta é respondida pelo Planner |
| **Ask** | uma resposta, sem ferramentas, nada é escrito ou executado |
| **Plan** | apenas o Planner — um plano, sem escritas e sem comandos |

`Shift+Tab` alterna o modo; o cartão do prompt sempre mostra o modo ativo.

### Teclas

| Tecla | Ação |
| --- | --- |
| `Enter` | enviar o prompt / confirmar um campo |
| `/` ou `Ctrl+P` | abrir a paleta de comandos |
| `Tab` | completar o comando selecionado |
| `↑` / `↓` | navegar pelo histórico do prompt (e pela paleta) |
| `←` / `→` | mover o cursor dentro do prompt |
| `Ctrl+U` | limpar o prompt |
| `Ctrl+A` / `Ctrl+E` | ir para o início / fim do prompt |
| `PageUp` / `PageDown` | rolar a transcrição |
| `Shift+Tab` | alternar o modo (Build → Asking → Talking) |
| `Ctrl+C` | cancelar o pipeline em execução (pressione novamente quando ocioso para sair) |
| `y` / `n` | aprovar ou negar uma escrita de arquivo ou comando pendente |

### Comandos slash (skills)

Digite `/` para abrir a paleta, ou `Ctrl+P`. Cada comando é listado com uma
descrição de uma linha.

| Grupo | Comandos |
| --- | --- |
| **Sessão** | `/help` `/skills` `/status` `/doctor` `/context` `/history` `/clear` `/quit` `/version` `/setup` `/skill` |
| **Provedor** | `/providers` `/provider` `/endpoint` `/models` `/use` `/model` `/key` `/api` `/save` `/allowhost` |
| **Workspace** | `/workspace` `/files` `/read` `/diff` `/git` `/run` `/test` |
| **Agentes** | `/plan` `/ask` `/review` `/explain` |
| **Skills de build** | `/web` `/site` `/app` `/uiux` `/integrate` `/fix` `/init` |
| **Seus próprios** | cada skill que você escreveu ou instalou, pelo nome dela |

| Comando | O que faz |
| --- | --- |
| `/status` | provedor, modelo, endpoint, formato de transmissão, workspace e caminho da configuração |
| `/doctor` | verificar a configuração, a confiança do host e a conexão |
| `/providers` | listar todos os presets de provedores integrados |
| `/provider <id\|url> [style] [auth]` | alternar provedor, endpoint, formato de transmissão e estilo de credencial |
| `/endpoint [url]` | mostrar ou definir o endpoint da API |
| `/models` | abrir o catálogo da API — a contagem total, um campo de busca e a lista |
| `/use <n\|id>` | alternar para um modelo por número (de `/models`) ou por id |
| `/model [id]` | abrir o catálogo ou definir o modelo diretamente quando um id é informado |
| `/api [provider]` | **o jeito fácil** — pedir a chave, armazená-la e escolher um modelo |
| `/key` | definir a chave da API (mascarada, armazenada localmente, nunca exibida) |
| `/setup` | abrir o assistente completo de configuração (provedor, chave, endpoint, modelo, teste) |
| `/save` | salvar provedor, endpoint e modelo localmente |
| `/allowhost <host>` | reconhecer um host para que a chave possa ser enviada a ele |
| `/workspace [path]` | mostrar ou trocar a pasta em que os agentes trabalham (sem argumento, abre o seletor) |
| `/web <what>` | briefing pré-instalado: construir um site responsivo completo |
| `/site <what>` | alias de `/web` |
| `/app <what>` | construir uma aplicação web completa e funcional |
| `/uiux <what>` | auditar e melhorar a UI/UX do projeto atual |
| `/integrate <api>` | conectar uma API externa mantendo a chave no servidor |
| `/fix <what>` | reproduzir e corrigir um bug no projeto atual |
| `/init` | analisar o repositório e escrever um `AGENTS.md` para os agentes |
| `/files [dir]` | listar os arquivos do workspace |
| `/read <path>` | mostrar um arquivo do workspace |
| `/diff` | mostrar as alterações não commitadas (git somente leitura) |
| `/git <args>` | executar um comando git somente leitura |
| `/run <command>` | executar um comando permitido **após** o prompt de aprovação |
| `/test` | executar o comando de teste do projeto após o prompt de aprovação |
| `/plan <task>` | executar apenas o agente Planner — sem escritas |
| `/ask <question>` | fazer uma pergunta ao modelo — sem ferramentas, sem alterações |
| `/review [task]` | executar o agente Reviewer sobre o workspace atual |
| `/explain <path>` | explicar um arquivo no workspace |
| `/skill new\|install\|list\|remove` | gerenciar suas próprias skills (veja abaixo) |

As skills que acessam o sistema de arquivos ou executam um comando passam pela mesma política e pelo mesmo gate de aprovação que os agentes.

### Suas próprias skills

Uma skill é um pequeno arquivo markdown com um nome e uma instrução. Você escreve uma, ou baixa uma, e ela se torna um comando que você pode executar pelo nome dela.

```
/skill new deploy
created …/veronica-code/skills/deploy.md
Edit the file, then run it with /deploy.
```

Dois formatos são aceitos — markdown com front matter, ou JSON simples:

```markdown
---
name: deploy
description: Ship the current build
---
Run the build, then tell me what changed.
```

```json
{
  "name": "deploy",
  "description": "Ship the current build",
  "instructions": "Run the build, then tell me what changed."
}
```

| Comando | O que faz |
| --- | --- |
| `/skill new <name>` | criar um modelo na sua pasta global de skills |
| `/skill install <path\|https-url>` | copiar uma skill de um arquivo ou de um download |
| `/skill list` | mostrar suas próprias skills |
| `/skill remove <name>` | excluir uma delas |

Onde elas ficam:

| Escopo | Localização |
| --- | --- |
| Global (todos os projetos) | `<config dir>/skills/` |
| Do projeto (apenas esta pasta) | `<workspace>/.veronica/skills/` |

Uma skill do projeto tem prioridade sobre uma global com o mesmo nome. Os downloads são restritos a `https://`, o arquivo não pode ter mais de 256 KB e o nome precisa ser uma palavra simples em minúsculas — assim, uma skill baixada não pode introduzir algo inesperado. Suas skills são registradas no mesmo registro que as integradas: elas aparecem na paleta, em `/help` e são executadas pelo nome.

### Skills de build pré-instaladas

Elas acompanham toda instalação, para que uma sessão nova possa construir algo real sem uma explicação longa:

| Skill | O briefing que ela fornece ao pipeline |
| --- | --- |
| `/web <idea>` | um site responsivo completo: HTML semântico, CSS moderno, JS acessível, conteúdo real, sem placeholders |
| `/app <idea>` | um app web completo: estados de carregamento/vazio/erro, formulários validados, dados persistentes, segredos no lado do servidor |
| `/uiux <focus>` | ler a UI existente, identificar os problemas reais e então implementar as correções |
| `/integrate <api>` | um proxy no lado do servidor para a chave, requisições validadas, timeouts, estados de fallback |
| `/fix <bug>` | reproduzir a partir do código, fazer a menor alteração correta, verificar |
| `/init` | ler o repositório e escrever um `AGENTS.md` com os comandos e convenções reais |

Elas são executadas pelo pipeline normal de quatro agentes, então o gate de aprovação ainda se aplica a cada escrita. Os briefings pedem a primeira versão **completa** em uma única execução; o refinamento vem depois que ela funciona.

### Instruções do projeto e menções `@file`

Antes do primeiro turno, cada agente lê o arquivo de instruções do próprio projeto, nesta ordem:

1. `AGENTS.md`
2. `VERONICA.md`
3. `.veronica/instructions.md`

Use-os para o comando de build, o comando de teste e as convenções que o modelo deve seguir. O `/init` escreve o primeiro para você. O texto é lido pela mesma proteção de workspace que qualquer outro arquivo, então um symlink não pode trazer um arquivo de fora da pasta.

Digite `@src/App.tsx` em qualquer lugar de um prompt para anexar o conteúdo desse arquivo à tarefa. Até cinco arquivos são anexados, cada um truncado em 12.000 caracteres; as mesmas regras de caminho se aplicam (sem segredos, sem sair do workspace).

## 7. Provedores e modelos

Veronica Code não se importa com quem você conversa. Ela conhece **três formatos de comunicação** e
**quatro formas de anexar uma credencial**, e vem com predefinições para os
provedores que as pessoas realmente usam.

| Formato de comunicação | Requisição | Resposta |
| --- | --- | --- |
| `openai` | `POST /chat/completions` | `choices[0].message.content` |
| `anthropic` | `POST /messages` | `content[].text` |
| `gemini` | `POST /models/{model}:generateContent` | `candidates[0].content.parts[].text` |

| Estilo de credencial | Como a chave é enviada |
| --- | --- |
| `bearer` | `Authorization: Bearer …` |
| `x-api-key` | `x-api-key: …` (ou `x-goog-api-key` para Gemini) |
| `api-key` | `api-key: …` |
| `query` | `?key=…` |

| Predefinição | Endpoint | Formato | Credencial |
| --- | --- | --- | --- |
| OpenRouter | `https://openrouter.ai/api/v1` | openai | bearer |
| OpenAI | `https://api.openai.com/v1` | openai | bearer |
| Anthropic | `https://api.anthropic.com/v1` | anthropic | x-api-key |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | gemini | x-goog-api-key |
| DeepSeek | `https://api.deepseek.com/v1` | openai | bearer |
| Groq | `https://api.groq.com/openai/v1` | openai | bearer |
| Together | `https://api.together.xyz/v1` | openai | bearer |
| Mistral | `https://api.mistral.ai/v1` | openai | bearer |
| Fireworks | `https://api.fireworks.ai/inference/v1` | openai | bearer |
| Cerebras | `https://api.cerebras.ai/v1` | openai | bearer |
| xAI | `https://api.x.ai/v1` | openai | bearer |
| Cohere | `https://api.cohere.ai/compatibility/v1` | openai | bearer |
| NVIDIA | `https://integrate.api.nvidia.com/v1` | openai | bearer |
| SiliconFlow | `https://api.siliconflow.cn/v1` | openai | bearer |
| Hugging Face | `https://router.huggingface.co/v1` | openai | bearer |
| GitHub Models | `https://models.github.ai/inference` | openai | bearer |
| Perplexity | `https://api.perplexity.ai` | openai | bearer |
| Chutes AI | `https://llm.chutes.ai/v1` | openai | bearer |
| SambaNova | `https://api.sambanova.ai/v1` | openai | bearer |
| DeepInfra | `https://api.deepinfra.com/v1/openai` | openai | bearer |
| Kimi (Moonshot) | `https://api.moonshot.ai/v1` | openai | bearer |
| Zhipu GLM | `https://open.bigmodel.cn/api/paas/v4` | openai | bearer |
| Nebius AI Studio | `https://api.studio.nebius.ai/v1` | openai | bearer |
| MiniMax | `https://api.minimax.io/v1` | openai | bearer |
| Ollama | `http://127.0.0.1:11434/v1` | openai | bearer (opcional) |
| LM Studio | `http://127.0.0.1:1234/v1` | openai | bearer (opcional) |
| Personalizado | *seu endpoint* | qualquer um dos três | qualquer uma das quatro |

Qualquer coisa que não esteja na lista ainda funciona — escolha **Personalizado** e selecione o
formato e o estilo de credencial:

```bash
veronica --provider custom \
     --base-url https://my-gateway.internal/v1 \
     --api-style anthropic --auth-style bearer \
     --model my-model --configure
```

ou dentro da TUI:

```
/provider https://my-gateway.internal/v1 anthropic bearer
```

O formato e o estilo de credencial são detectados a partir da URL quando não são
informados, e uma URL colada que ainda contenha o caminho da operação
(`…/v1/chat/completions`) é normalizada. Se a primeira forma do endpoint responder
com um 404, o cliente tenta novamente com `/v1` acrescentado, de modo que tanto `https://host` quanto
`https://host/v1` funcionam. Um provedor sem um catálogo de modelos é um aviso, não
um erro — defina o ID do modelo com `/model <id>`.

A chave do Gemini é enviada como um cabeçalho, nunca como um parâmetro de consulta, para não
vazar para logs de acesso ou cabeçalhos `Referer`.

Alternar de provedor ou modelo é instantâneo e não exige reinicialização. O
catálogo da API é obtido da própria API, então ele sempre mostra os
modelos que a *sua* conta pode usar:

```
/models
╭────────────────────────────────────────────────────────────────────────────╮
│ models OpenRouter  431 total                                                 │
│ search gpt▌                                                                  │
│ ❯ gpt-4o-mini                          128k                                   │
│   gpt-4.1-mini                         128k                                   │
╰────────────────────────────────────────────────────────────────────────────╯
```

Digite para pesquisar, `↑` / `↓` para mover, `Enter` para usar o modelo, `Esc` para manter o
atual. A antiga lista numerada ainda funciona: `/use 3` seleciona o terceiro modelo
do catálogo.

Um endpoint **personalizado** precisa ser confirmado uma vez, porque uma credencial nunca deve
ser enviada para um host que você não escolheu:

```bash
veronica --allow-host my-gateway.internal
# or
export VERONICA_ALLOW_HOST=my-gateway.internal
# or inside the TUI
/allowhost my-gateway.internal
```

Endereços de loopback (`127.0.0.1`, `localhost`) são confiáveis automaticamente, o que
faz os modelos locais funcionarem sem cerimônia extra.

### A API é lida da chave

A maioria dos provedores coloca o nome do próprio serviço dentro da chave:

| O começo da chave | A API é |
| --- | --- |
| `nvapi-` | NVIDIA NIM |
| `sk-or-v1-` | OpenRouter |
| `sk-ant-` | Anthropic |
| `sk-proj-`, `sk-svcacct-` | OpenAI |
| `gsk_` | Groq |
| `hf_` | Hugging Face |
| `csk-` | Cerebras |
| `xai-` | xAI |
| `pplx-` | Perplexity |
| `aiza` | Google Gemini |

Quando você cola uma chave assim, o app lê o prefixo **localmente** — nenhuma
requisição sai da máquina — e muda para aquela API: o endpoint, a lista de
modelos e o nome no cabeçalho seguem a chave:

```
/api
└─ Paste your API key. It is masked while you type, stored locally and never printed.
   ▌ API key for NVIDIA NIM: ••••••••••••••••••••••••••
   ✓ This key belongs to NVIDIA NIM — the app switched to it.
```

Duas regras mantêm isso seguro:

- **Uma chave que não diz nunca é adivinhada.** Muitos provedores compartilham o
  prefixo `sk-…`, então o app não escolhe um deles por você: ele pergunta.
  Pressione `Ctrl+G` enquanto o prompt da chave está aberto para ver a lista de
  provedores — a chave que você já colou é mantida.
- **Uma chave nunca viaja para um host que você não escolheu.** A detecção é uma
  verificação de prefixo na sua máquina, não uma sondagem de uma dúzia de
  provedores com a sua credencial.

Se a API rejeitar a chave, a lista de modelos da API antiga é limpa na hora, o
app diz qual API recusou a chave e abre a lista de provedores, então os modelos
de outra API nunca ficam na tela.

### O roteador: como uma chave vira uma requisição

Tudo sobre "qual API é esta, e como eu falo com ela" mora em um único módulo,
`src/llm/router.ts`. Ele é puro e vive apenas na memória — sem banco de dados,
sem cache em disco, sem estado que sobreviva ao processo.

| Etapa | O que acontece |
| --- | --- |
| **Inspeção da chave** | O prefixo da chave é lido **nesta máquina**: `nvapi-` → NVIDIA NIM, `sk-ant-` → Anthropic, `sk-or-v1-` → OpenRouter, `gsk_` → Groq, `hf_` → Hugging Face, `aiza` → Gemini, e mais. A tabela de prefixos é unida aos presets de provedor, então o registro conhece a **URL base**, o **formato de wire** e o **cabeçalho** em que a credencial entra. |
| **Fallback** | Uma chave que não diz de qual serviço veio é assumida como **compatível com OpenAI** e verificada contra o endpoint **que você escolheu**: o roteador chama `/models` e `/v1/models` e fica com a resposta que traz modelos. Uma chave nunca é jogada contra uma lista de hosts para ver quem responde — um endpoint, o que está em uso. Se esse endpoint recusar a chave, a lista de provedores abre. |
| **Busca paralela** | As duas formas de catálogo de um endpoint são pedidas **ao mesmo tempo**, então um provedor que publica `/v1/models` não precisa esperar a tentativa em `/models` falhar antes. |
| **Normalização** | `data`, `models`, `result`, `items`, um array puro, nomes `models/<id>`, janelas de contexto sob cinco nomes diferentes — toda resposta vira a mesma lista de entradas de modelo, então o seletor nunca precisa saber quem publicou. |

O roteador nunca inventa: um id de modelo, um rótulo ou uma janela de contexto
que o provedor não publica simplesmente não aparece.

## 8. Opções de linha de comando

```
veronica [options]                 start the terminal UI
veronica --configure               save the configuration without starting the UI
veronica --list-models             list the models the provider offers
veronica --list-providers          list every built-in provider preset
veronica --check                   verify the configuration and the connection
veronica --install-launcher        install the macOS Spotlight launcher
veronica --remove-launcher         remove the macOS Spotlight launcher

  -v, --version                 print the version
  -h, --help                    print the help
      --provider <id>            provider preset or "custom"
      --base-url <url>           provider endpoint
      --model <id>              model to use
      --api-style <style>        wire format: openai | anthropic | gemini
      --auth-style <style>       credential: bearer | x-api-key | api-key | query
      --workspace <dir>          directory the agents may touch (default: current)
      --allow-host <host>       acknowledge a host for credential delivery (repeatable)
      --configure               persist provider, endpoint, model and key
      --save                    persist the values above to the local config
      --list-models             fetch and print the model catalogue
      --list-providers          print the provider presets
      --check                   validate configuration and connectivity
      --install-launcher        write ~/Applications/Veronica Code.app (macOS)
      --remove-launcher         delete that bundle again (macOS)
      --verbose                 write a debug log to the local config directory
```

Deliberadamente, não há **nenhuma flag `--api-key`**: uma chave na linha de comando acaba no histórico do shell e na lista de processos. Use o assistente, `/key` ou a variável de ambiente:

```bash
VERONICA_API_KEY='…' veronica --provider openrouter \
  --base-url https://openrouter.ai/api/v1 \
  --model openai/gpt-4o-mini --configure
```

`--configure` grava a chave no arquivo de configuração da plataforma com o modo `0600` e nunca a imprime.

## 9. Configuração

| Plataforma | Localização |
| --- | --- |
| macOS | `~/Library/Application Support/veronica-code/config.json` |
| Linux | `$XDG_CONFIG_HOME/veronica-code/config.json` (ou `~/.config/…`) |
| Windows | `%APPDATA%\veronica-code\config.json` |

O arquivo contém o provedor, o endpoint, o modelo, os hosts reconhecidos e a chave de API. Ele é criado com o modo `0600`.

### Variáveis de ambiente

| Variável | Finalidade |
| --- | --- |
| `VERONICA_API_KEY` | a chave de API (tem precedência sobre o valor armazenado) |
| `VERONICA_PROVIDER` | `openrouter`, `openai`, `anthropic`, `gemini`, `custom` |
| `VERONICA_BASE_URL` | o endpoint |
| `VERONICA_MODEL` | o ID do modelo |
| `VERONICA_ALLOW_HOST` | lista de hosts reconhecidos separados por vírgula |
| `VERONICA_LOG_LEVEL` | `debug`, `info`, `warn`, `error` |

Precedência: **linha de comando → ambiente → arquivo de configuração → padrão do provedor.**

## 10. Desenvolvimento

```bash
npm install
npm run build       # tsc → dist/
npm test            # build + unit tests
npm run typecheck   # tsc --noEmit
```

### Estrutura do projeto

```
src/
  index.ts              executable entry point (shebang)
  cli.ts                argument parsing, --check, --list-models, help
  config.ts             platform config paths, 0600 storage, precedence rules
  llm/
    types.ts            chat + error types
    providers.ts        OpenAI-compatible, Anthropic and Gemini adapters
    client.ts           timeout, retry with backoff, redirect refusal
    modelPicker.ts      choosing and filtering a model from the provider's catalogue
    modelRef.ts         vendor/name model ids (adapted from opencode, MIT)
  agents/
    types.ts            agent/action types, the intent + plan protocol, tolerant JSON parser
    prompts.ts          one system prompt per stage
    orchestrator.ts     the linear state machine and the tool loop
  safety/
    paths.ts            workspace containment, sensitive-file refusal
    commands.ts         command allow-list
    endpoint.ts         endpoint trust
    env.ts              child-process environment filtering
  tools/
    fsTools.ts          read, atomic write, preview
    exec.ts             shell-free process execution
  ui/
    App.tsx             the Ink application: transcript, palette, modes, approvals
    layout.ts           every band measured so the screen never scrolls
    useTerminalSize.ts  live rows/columns, so resize and minimise are safe
    skills.ts           the slash-command registry (palette + /help + dispatcher)
    skillPacks.ts       the pre-installed web / app / uiux / api / fix briefs
    userSkills.ts       loading, creating and installing the user's own skills
    logo.ts             the block wordmark and its colour ramp
    mascot.ts           the generated mascot grid (half blocks) — do not edit by hand
    fit.ts              cutting text to a width so no band ever wraps
    providerName.ts     the real API name (preset label or endpoint host)
    theme.ts            colour palette and the Build / Asking / Talking modes
    types.ts            transcript entry and agent row types
    components/         top bar, pipeline strip, prompt card, palette, footer,
                        sidebar, output pane, model picker, approval dialog,
                        workspace band, splash, setup wizard
  version.ts            the package version, read without importing the CLI
scripts/
  clean.mjs             removes dist/
  run-tests.mjs         runs the compiled test files
  postbuild.mjs         shebang + executable bit for the bin entry
  translate-readme.mjs  translates README.md into another language
tests/                  node:test suites
```

### Testes

```bash
npm test
```

As suítes cobrem a política de comandos, a contenção de caminhos e escapes por symlink, a recusa de arquivos sensíveis, a confiança no endpoint, a filtragem do ambiente, o parser JSON do agente, a transição somente para frente do pipeline, os adaptadores de provedor (todos os três formatos wire e todos os quatro estilos de credencial), o registro de skills, suas próprias skills, os briefs de build pré-instalados, as regras do seletor de workspace, o wordmark, o seletor de modelo, o layout medido (todas as faixas cabem, mesmo em 20×8 e durante um redimensionamento) e o ajuste de texto que impede que o layout quebre de linha.

A própria interface é verificada em um terminal real, não em um mock: um harness PTY executa a CLI compilada contra um provedor falso local e faz asserções sobre o fluxo bruto de bytes. Ele cobre o gate de aprovação em ambas as direções (aprovar grava o arquivo e executa o comando, negar não grava nada), o fluxo `/api` com uma chave mascarada, o seletor de modelo pesquisável (abrir, contar, pesquisar, selecionar, persistir, reabrir), o splash em 130×40 e o layout estreito em 40×24. Uma medição separada digita na paleta de comandos e compara as linhas renderizadas antes e depois de cada tecla, que é como o flicker da paleta foi detectado e comprovadamente corrigido.

### Traduções

O README em inglês é a fonte da verdade. Os arquivos de tradução ficam ao lado dele:

| Idioma | Arquivo |
| --- | --- |
| Inglês | [`README.md`](README.md) |
| Chinês Simplificado | [`README.zh-CN.md`](README.zh-CN.md) |
| Português Brasileiro | [`README.pt-BR.md`](README.pt-BR.md) |
| Bengali | [`README.bn.md`](README.bn.md) |

Para adicionar outro idioma, use o modelo configurado:

```bash
npm run translate-readme -- --lang zh-CN
npm run translate-readme -- --lang pt-BR --force
npm run translate-readme -- --all
```

O script divide o README nos títulos de nível superior (nunca dentro de um bloco de código), traduz cada trecho, verifica se o número de blocos de código e títulos não mudou e grava o resultado de forma atômica. Ele nunca imprime a chave de API. Os códigos de idioma conhecidos ficam no topo de `scripts/translate-readme.mjs`.

### Por que este formato

[`docs/HYBRID-NOTES.md`](docs/HYBRID-NOTES.md) registra o que foi estudado em
[opencode](https://github.com/anomalyco/opencode),
[Kimi Code](https://github.com/MoonshotAI/kimi-code) e
[DeepSeek Coder](https://github.com/deepseek-ai/deepseek-coder), quais ideias
foram adotadas e quais foram deliberadamente deixadas de fora. [`SECURITY.md`](SECURITY.md)
é o modelo de ameaças por trás da escolha do workspace, do gate de aprovação e das
regras de endpoint.

### O teste de fumaça interativo

Os testes unitários não conseguem pressionar teclas. No macOS ou Linux com `expect` instalado, este comando conduz a interface compilada em um pseudo-terminal real:

```bash
npm run build
work=$(mktemp -d)
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" current
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" skip
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" typed "$work/project"
```

Ele prova que o seletor aparece sem `--workspace`, que “usar esta pasta” chega ao prompt, que um caminho digitado aparece no cartão de prompt, que `--workspace` pula a pergunta e que `ctrl+c` encerra limpo.

### O autoteste ao vivo

Os testes unitários provam a lógica; o autoteste prova a **sua** configuração:

```bash
npm run selftest
```

Ele lê a configuração armazenada (a chave permanece oculta), verifica a confiança no endpoint, busca o catálogo de modelos, faz uma pergunta ao modelo e então executa **todo o pipeline de quatro agentes** em um diretório temporário descartável — incluindo o gate de aprovação e o arquivo que o Coder propõe. Ele imprime `passed/total
checks passed` e sai com código diferente de zero se algo estiver quebrado.

---

## 11. Folha de referência rápida

### 11.1 As tarefas que você realmente vai fazer

| Eu quero… | Faça isto |
| --- | --- |
| Instalar globalmente | `./install.sh` — o pacote npm ainda não foi publicado |
| Instalar a partir deste repositório | `npm install && npm run setup` |
| Iniciar a UI | `veronica` |
| Iniciar pelo Spotlight (macOS) | `veronica --install-launcher` — depois digite `veronica` no Spotlight e pressione enter |
| Adicionar a chave de API (o jeito fácil) | `/api` dentro da TUI → cole a chave → o modelo é escolhido para você |
| Abrir o assistente de configuração completo | `/setup` dentro da TUI |
| Mudar o modelo | `/model` abre o seletor (busca + enter), `/model <id>` define diretamente, `/use <n>` escolhe o n-ésimo modelo |
| Fazer uma pergunta sem tocar nos seus arquivos | apenas digite — o Planner responde e o Coder nunca é iniciado |
| Pedir para construir algo | "crie um site da BMW nesta pasta" — o pipeline completo é executado, cada escrita pede aprovação |
| Garantir que tudo funciona | `npm run selftest` |
| Verificar apenas a configuração e a conexão | `veronica --check` |
| Mudar para outro provedor | `veronica --provider anthropic --base-url https://api.anthropic.com/v1 --api-style anthropic --auth-style x-api-key --configure` |
| Armazenar uma chave | `VERONICA_API_KEY='…' veronica --provider openrouter --configure`, ou `/api` dentro da TUI |
| Ver quais modelos existem | `veronica --list-models`, ou `/models` para buscar no catálogo na TUI |
| Ver quais provedores existem | `veronica --list-providers`, ou `/providers` |
| Escrever uma skill própria | `/skill new deploy` → edite o arquivo → execute `/deploy` |
| Baixar uma skill | `/skill install https://example.com/skill.md` → execute-a pelo nome |
| Planejar sem alterar nada | `/plan add a health endpoint` (ou `Shift+Tab` → **Plan**) |
| Fazer uma pergunta sem ferramentas | `/ask how does the retry work?` |
| Revisar o workspace | `/review` |
| Executar os testes do projeto | `/test` — ele pede aprovação primeiro |
| Inspecionar o workspace | `/files`, `/read src/config.ts`, `/diff`, `/git status` |
| Ler um arquivo para o modelo | os agentes fazem isso sozinhos; o Planner olha antes de planejar |
| Cancelar um pipeline em execução | `Ctrl+C` |
| Sair | `/quit`, ou `Ctrl+C` duas vezes |

### 11.2 Os comandos que importam

| Comando | O que faz |
| --- | --- |
| `npm run build` | limpeza → `tsc` → `dist/` |
| `npm test` | build + as suítes unitárias |
| `npm run selftest` | build + um teste ao vivo contra sua chave e provedor armazenados |
| `npm run typecheck` | apenas tipos, sem emissão |
| `npm run setup` | build + `npm link` → `veronica` no seu `PATH` |
| `node dist/src/index.js --check` | configuração + confiança no endpoint + conexão |

### 11.3 O código que importa

| Arquivo | Por que importa |
| --- | --- |
| `src/agents/orchestrator.ts` | O coração. `PIPELINE` é a ordem, `canTransitionTo` a torna somente para frente, `runAgent` é o loop de ferramentas limitado, e `writeFile` / `runShellCommand` são os únicos lugares que tocam a máquina — ambos chamam o gate primeiro. |
| `src/agents/types.ts` | `parseAgentTurn` — o parser tolerante que entende o que um modelo realmente responde. |
| `src/agents/prompts.ts` | Um prompt de sistema por etapa; é aqui que as ferramentas permitidas de cada agente são definidas. |
| `src/safety/paths.ts` | Contenção no workspace e a recusa de arquivos sensíveis. Nada fora do workspace pode ser lido ou escrito. |
| `src/safety/commands.ts` | A lista de comandos permitidos. Um comando que não está nela nunca chega ao prompt de aprovação. |
| `src/safety/endpoint.ts` | Confiança no endpoint — a chave só vai para um host conhecido, um loopback ou um que você reconheceu. |
| `src/safety/env.ts` | A pequena lista de permissão de variáveis de ambiente passada aos processos filhos, para que a chave nunca seja herdada. |
| `src/llm/client.ts` | Timeout, nova tentativa com backoff, recusa de redirecionamento e o fallback para `/v1`. |
| `src/llm/providers.ts` | Os três formatos wire × quatro estilos de credencial. É isso que faz "qualquer API" funcionar. |
| `src/config.ts` | Presets de provedor, as regras de precedência e o arquivo de configuração `0600`. |
| `src/ui/App.tsx` | O único responsável pela entrada da TUI; o layout é medido antes de ser desenhado. |
| `src/ui/skills.ts` | Um único registro que alimenta a paleta, `/help` e o dispatcher — um novo comando vai em um só lugar. |
| `src/ui/userSkills.ts` | Suas próprias skills: carregá-las, criá-las, instalá-las e removê-las com segurança. |
| `src/ui/logo.ts` | O wordmark em blocos e a rampa de cores de laranja para rosa. |
| `src/ui/components/Splash.tsx` | A caixa de boas-vindas: mascote, barra, logotipo grande e API/modelo/modo — tudo planejado antes de ser desenhado. |
| `src/launcher/macApp.ts` | O launcher do Spotlight no macOS: escrever e remover o bundle `.app`. |
| `src/llm/modelPicker.ts` | Escolhe o modelo para você quando a chave chega. |
| `src/ui/components/ApprovalModal.tsx` | A caixa de diálogo de aprovação; `approvalModalRows()` a mantém dentro da tela. |
| `src/tools/exec.ts` | Execução sem shell: o comando é iniciado diretamente, então encadeamento e redirecionamento não existem. |
| `src/tools/fsTools.ts` | Escritas atômicas (arquivo temporário + renomeação). |
| `scripts/selftest.mjs` | O autoteste ao vivo — ele prova que sua chave, seu provedor e todo o pipeline funcionam. |

### 11.4 As regras que o código nunca quebra

1. O pipeline é **somente para frente**: Planner → Coder → Reviewer → Executor, sem
   transição para trás, e uma falha interrompe a execução com um motivo.
2. **Somente o Coder escreve arquivos. Somente o Executor executa comandos.** Os outros
   dois estágios são somente leitura.
3. **Nada é escrito ou executado sem um `y` explícito.** Uma proposta negada não
   interrompe a execução — o agente é informado de que foi negada e continua.
4. **Todo caminho permanece dentro do workspace**, e arquivos sensíveis (`.env`,
   `*.pem`, `*.key`, `.ssh/`, `.aws/`) nunca são lidos, escritos ou exibidos.
5. **A chave nunca chega a um log, a um processo filho ou a um host não reconhecido**,
   e ela nunca é exibida de volta para você.
6. **Somente uma solicitação de build executa o Coder.** O Planner decide a intenção em
   seu primeiro turno; uma pergunta ou uma saudação é respondida pelo Planner e os
   estágios restantes são marcados como *ignorados* — eles nunca são ignorados
   silenciosamente por qualquer outra coisa.

### 11.5 O loop, em código

O gate de aprovação — o motivo pelo qual a ferramenta é segura para executar:

```ts
// src/agents/orchestrator.ts
this.emitEvent({type: 'approval', request});
const approved = await this.gate.request(request);   // the human says yes or no
this.emitEvent({type: 'approval-resolved', request, approved});
if (!approved) return 'DENIED: the user declined this change. Continue without it.';
```

O pipeline linear:

```ts
// src/agents/orchestrator.ts
for (const agent of PIPELINE) {
  if (!this.canTransitionTo(agent)) {
    throw new Error(`Illegal pipeline transition: ${String(this.currentAgent)} → ${agent}`);
  }
  this.emitEvent({type: 'phase', agent, status: 'started'});
  // … run the stage, then hand its result to the next one
}
```

### 11.6 Quando algo dá errado

| Sintoma | Correção |
| --- | --- |
| "the endpoint is not trusted" | `veronica --allow-host <host>` ou `/allowhost <host>` |
| "no model catalogue" | o provedor não tem um endpoint `/models` — defina o id com `/model <id>` |
| 404 na primeira chamada | o cliente já tenta novamente com `/v1`; se ainda falhar, verifique a URL |
| 401 / 403 | chave errada para aquele endpoint — substitua-a com `/api` |
| a caixa de diálogo de aprovação não está visível | redimensione o terminal: o layout é medido, não adivinhado |
| o modelo parece entrar em loop | cada estágio tem um orçamento de turnos; o estágio para e relata o que encontrou |
| um comando é recusado | ele não está na allow-list — execute-o você mesmo |
| um arquivo é recusado | ele está fora do workspace ou é um arquivo sensível |

---

<p align="center">
  <b>By AV Ecosystem</b>
</p>

<hr>

## Licença

MIT — veja [LICENSE](LICENSE).

## Citação

```bibtex
@software{veronica_code,
  title  = {Veronica Code: a terminal AI coding agent with a linear four-agent pipeline},
  author = {{AV Ecosystem}},
  year   = {2026},
  url    = {https://github.com/Avecosystem/VERONICA-CODE}
}
```

## Contato

- Repositório: <https://github.com/Avecosystem/VERONICA-CODE>
- Problemas: <https://github.com/Avecosystem/VERONICA-CODE/issues>
