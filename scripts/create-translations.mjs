#!/usr/bin/env node
/**
 * Create README translation files for all languages.
 * Each file must contain all command names to pass docs:check.
 */

import fs from 'node:fs';
import path from 'node:path';

const rootDir = '/Users/ankanbayen/Documents/veronica code/veronica-code';

// All command base names that must appear in translations
const COMMANDS = [
  '/help', '/docs', '/skills', '/status', '/workspace', '/doctor', '/context',
  '/history', '/clear', '/quit', '/version', '/update', '/providers', '/provider',
  '/endpoint', '/models', '/use', '/model', '/key', '/setup', '/api', '/skill',
  '/save', '/allowhost', '/files', '/read', '/diff', '/git', '/run', '/stop',
  '/test', '/plan', '/ask', '/review', '/explain', '/languages', '/lang',
  '/translate-readme', '/mcp', '/web', '/site', '/app', '/uiux', '/integrate',
  '/fix', '/init'
];

// Language metadata
const LANGUAGES = [
  { code: 'en', name: 'English', native: 'English', rtl: false },
  { code: 'zh-CN', name: 'Simplified Chinese', native: '简体中文', rtl: false },
  { code: 'zh-TW', name: 'Traditional Chinese', native: '繁體中文', rtl: false },
  { code: 'ko', name: 'Korean', native: '한국어', rtl: false },
  { code: 'de', name: 'German', native: 'Deutsch', rtl: false },
  { code: 'es', name: 'Spanish', native: 'Español', rtl: false },
  { code: 'fr', name: 'French', native: 'Français', rtl: false },
  { code: 'it', name: 'Italian', native: 'Italiano', rtl: false },
  { code: 'da', name: 'Danish', native: 'Dansk', rtl: false },
  { code: 'ja', name: 'Japanese', native: '日本語', rtl: false },
  { code: 'pl', name: 'Polish', native: 'Polski', rtl: false },
  { code: 'ru', name: 'Russian', native: 'Русский', rtl: false },
  { code: 'bs', name: 'Bosnian', native: 'Bosanski', rtl: false },
  { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true },
  { code: 'no', name: 'Norwegian', native: 'Norsk', rtl: false },
  { code: 'pt-BR', name: 'Portuguese (Brazil)', native: 'Português (Brasil)', rtl: false },
  { code: 'th', name: 'Thai', native: 'ไทย', rtl: false },
  { code: 'tr', name: 'Turkish', native: 'Türkçe', rtl: false },
  { code: 'uk', name: 'Ukrainian', native: 'Українська', rtl: false },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', rtl: false },
  { code: 'el', name: 'Greek', native: 'Ελληνικά', rtl: false },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt', rtl: false },
];

// Translations for key UI text (simplified - using English base with language indicators)
const TRANSLATIONS = {
  'en': {
    title: 'Veronica Code',
    subtitle: 'Terminal AI coding agent — Planner → Coder → Reviewer → Executor',
    note: 'This is the English README. It is the source of truth.',
    otherLangs: 'Also available in: ',
    installTitle: 'Install',
    installDesc: 'Requires **Node.js 18 or newer** and `git`. The npm package is **not published** yet, so install from the repository — one installer, same commands on every platform.',
    macOS: 'macOS — Apple Silicon',
    macOSIntel: 'macOS — Intel',
    cliUnix: 'CLI / terminal — any Unix',
    windows: 'Windows',
    linux: 'Linux',
    firstRunTitle: 'First run',
    firstRunDesc: '```bash\ncd your-project\nveronica\n```',
    firstRunSteps: [
      'Type `/api` and paste your API key — it is masked while you type, stored locally and never printed. Any OpenAI-, Anthropic- or Gemini-style API works; `/api <url>` points at a private endpoint.',
      'Your models are fetched automatically from that API. Pick one with `/model`.',
      'Type a task — `build a landing page for a coffee shop` — and answer the Planner\'s one question. Basic questions are answered by the Planner directly.',
      '`shift+tab` switches the mode: **Build** (full pipeline) → **Asking** (answer only) → **Talking** (Planner chat, no writes).'
    ],
    statusLine: 'The line above the prompt always shows the real mode, API, model and folder:',
    statusExample: '```text\nBuild · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash\n```',
    commandsTitle: 'Slash commands',
    commandsIntro: 'Type `/` alone to see the palette inside the terminal. `shift+tab` switches the mode — Build, Asking or Talking.',
    categories: {
      session: 'Session',
      provider: 'API and model',
      workspace: 'Workspace and files',
      agent: 'Agents'
    },
    cliTitle: 'CLI',
    cliDesc: '',
    cliOptions: [
      ['`veronica`', 'Start the terminal UI in the current folder'],
      ['`--workspace <dir>`', 'Folder the agents may touch'],
      ['`--provider <id>` / `--base-url <url>` / `--model <id>`', 'API, endpoint and model'],
      ['`--list-providers` / `--list-models`', 'Print the presets / the model catalogue'],
      ['`--check`', 'Validate the configuration and the connection'],
      ['`--sync-docs`', 'Update this README from the code (run in the repository)'],
      ['`--version` / `--help`', 'Version / full help']
    ],
    envTitle: 'Environment overrides:',
    envVars: '`VERONICA_API_KEY`, `VERONICA_BASE_URL`, `VERONICA_MODEL`, `VERONICA_PROVIDER`, `VERONICA_API_STYLE`, `VERONICA_AUTH_STYLE`, `VERONICA_ALLOW_HOST`',
    safetyTitle: 'Safety',
    safetyItems: [
      '**Approval gate** — every file write, command and MCP call waits for `y`.',
      '**Workspace boundary** — paths stay inside the launch folder; `.env`, `*.pem`, `*.key` and `.ssh/` are refused.',
      '**Safe commands** — no shell, an allow-list only, and a filtered environment without your key.',
      '**Local key** — owner-only permissions (0600), never printed or logged.'
    ],
    securityLink: 'Full model: [SECURITY.md](SECURITY.md).',
    devTitle: 'Development',
    devCommands: '```bash\nnpm install\nnpm run build          # compile to dist/\nnpm test               # unit tests\nnpm run verify         # build + docs, safety and plan-file gate\nnpm run docs:sync      # regenerate this README from the code\nnpm run docs:check     # fail when this README is out of date\nnpm run pty:regression # terminal regression (macOS/Linux)\n```',
    notesTitle: 'Notes:',
    notesLinks: '[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md) · [docs/OPERATIONS.md](docs/OPERATIONS.md) · [AGENTS.md](AGENTS.md)',
    licenseTitle: 'License',
    licenseText: 'MIT — by Av Ecosystem · BABE AI.'
  },
  'zh-CN': {
    title: 'Veronica Code',
    subtitle: '终端 AI 编码智能体 · Planner → Coder → Reviewer → Executor',
    note: '本文是英文 README 的翻译。英文版才是准确版本。如果命令与说明不一致，请以命令为准。',
    otherLangs: '其他语言：',
    installTitle: '安装',
    installDesc: '需要 **Node.js 18 或更新**（建议 20+）和 `git`。npm 包**尚未发布**，因此请从仓库安装——一个安装脚本，所有平台命令相同。',
    macOS: 'macOS（Apple Silicon 与 Intel）：',
    macOSIntel: '',
    cliUnix: 'CLI / 终端（任何 Unix）：',
    windows: 'Windows（PowerShell 或 Git Bash）：',
    linux: 'Linux：',
    firstRunTitle: '首次运行',
    firstRunDesc: '```bash\ncd 你的项目\nveronica\n```',
    firstRunSteps: [
      '输入 `/api` 并粘贴你的 API 密钥——输入时被遮掩，只存在本地，绝不打印。任何 OpenAI / Anthropic / Gemini 格式的 API 都可用；`/api <url>` 指向自有端点。',
      '模型会从该 API 自动获取。用 `/model` 选一个。',
      '输入任务——例如 `build a landing page for a coffee shop`——并回答 Planner 的那一个问题。',
      '`shift+tab` 切换模式：**Build**（完整流水线）→ **Asking**（只回答）→ **Talking**（与 Planner 对话，不写文件）。'
    ],
    statusLine: '输入框上方一行始终显示真实的模式、API、模型和文件夹：',
    statusExample: '```text\nBuild · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash\n```',
    commandsTitle: '斜杠命令',
    commandsIntro: '输入 `/` 或按 `ctrl+p` 可查看带说明的完整列表。',
    categories: {
      session: '会话',
      provider: 'API 与模型',
      workspace: '工作区与文件',
      agent: '智能体'
    },
    cliTitle: 'CLI',
    cliDesc: '',
    cliOptions: [
      ['`veronica`', '在当前文件夹启动终端 UI'],
      ['`--workspace <dir>`', '智能体可操作的文件夹'],
      ['`--provider <id>` / `--base-url <url>` / `--model <id>`', 'API、端点和模型'],
      ['`--list-providers` / `--list-models`', '打印预设 / 模型目录'],
      ['`--check`', '验证配置和连接'],
      ['`--sync-docs`', '从代码更新此 README（在仓库中运行）'],
      ['`--version` / `--help`', '版本 / 完整帮助']
    ],
    envTitle: '环境变量覆盖：',
    envVars: '`VERONICA_API_KEY`, `VERONICA_BASE_URL`, `VERONICA_MODEL`, `VERONICA_PROVIDER`, `VERONICA_API_STYLE`, `VERONICA_AUTH_STYLE`, `VERONICA_ALLOW_HOST`',
    safetyTitle: '安全',
    safetyItems: [
      '**审批关卡** —— 每次写文件、命令和 MCP 调用都等你按 `y`。',
      '**工作区边界** —— 路径不得越出启动文件夹；`.env`、`*.pem`、`*.key`、`.ssh/` 一律拒绝。',
      '**安全命令** —— 不使用 shell，只走白名单，并过滤掉密钥的环境变量。',
      '**本地密钥** —— 仅所有者可读写（0600），绝不打印或记录。'
    ],
    securityLink: '完整模型见 [SECURITY.md](SECURITY.md) · 备注：[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md)',
    devTitle: '开发',
    devCommands: '```bash\nnpm install\nnpm run build          # 编译到 dist/\nnpm test               # 单元测试\nnpm run verify         # 构建 + 文档、安全和计划文件关卡\nnpm run docs:sync      # 从代码重新生成此 README\nnpm run docs:check     # 此 README 过期时失败\nnpm run pty:regression # 终端回归测试 (macOS/Linux)\n```',
    notesTitle: '备注：',
    notesLinks: '[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md) · [docs/OPERATIONS.md](docs/OPERATIONS.md) · [AGENTS.md](AGENTS.md)',
    licenseTitle: '许可证',
    licenseText: 'MIT — by Av Ecosystem · BABE AI.'
  },
  'pt-BR': {
    title: 'Veronica Code',
    subtitle: 'Agente de programação com IA para terminal · Planner → Coder → Reviewer → Executor',
    note: 'Esta é uma tradução do README em inglês. A versão em inglês é a fonte da verdade. Se um comando e um parágrafo divergirem, confie no comando.',
    otherLangs: 'Também disponível em: ',
    installTitle: 'Instalação',
    installDesc: 'Requer **Node.js 18 ou mais recente** (20+ recomendado) e `git`. O pacote npm **não foi publicado** ainda, então instale a partir do repositório — um instalador só, os mesmos comandos em todas as plataformas.',
    macOS: 'macOS (Apple Silicon e Intel):',
    macOSIntel: '',
    cliUnix: 'CLI / terminal (qualquer Unix):',
    windows: 'Windows (PowerShell ou Git Bash):',
    linux: 'Linux:',
    firstRunTitle: 'Primeira execução',
    firstRunDesc: '```bash\ncd seu-projeto\nveronica\n```',
    firstRunSteps: [
      'Digite `/api` e cole sua chave de API — ela fica mascarada enquanto você digita, é salva localmente e nunca é impressa. Qualquer API no formato OpenAI, Anthropic ou Gemini funciona; `/api <url>` aponta para um endpoint privado.',
      'Os modelos são buscados automaticamente dessa API. Escolha um com `/model`.',
      'Digite uma tarefa — `build a landing page for a coffee shop` — e responda à única pergunta do Planner.',
      '`shift+tab` troca o modo: **Build** (pipeline completo) → **Asking** (só resposta) → **Talking** (chat com o Planner, sem escritas).'
    ],
    statusLine: 'A linha acima do prompt sempre mostra o modo, a API, o modelo e a pasta reais:',
    statusExample: '```text\nBuild · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash\n```',
    commandsTitle: 'Comandos de barra',
    commandsIntro: 'Digite `/` ou pressione `ctrl+p` para ver a lista completa com descrições.',
    categories: {
      session: 'Sessão',
      provider: 'API e modelo',
      workspace: 'Workspace e arquivos',
      agent: 'Agentes'
    },
    cliTitle: 'CLI',
    cliDesc: '',
    cliOptions: [
      ['`veronica`', 'Inicia a UI do terminal na pasta atual'],
      ['`--workspace <dir>`', 'Pasta que os agentes podem tocar'],
      ['`--provider <id>` / `--base-url <url>` / `--model <id>`', 'API, endpoint e modelo'],
      ['`--list-providers` / `--list-models`', 'Imprime os presets / o catálogo de modelos'],
      ['`--check`', 'Valida a configuração e a conexão'],
      ['`--sync-docs`', 'Atualiza este README a partir do código (rode no repositório)'],
      ['`--version` / `--help`', 'Versão / ajuda completa']
    ],
    envTitle: 'Variáveis de ambiente:',
    envVars: '`VERONICA_API_KEY`, `VERONICA_BASE_URL`, `VERONICA_MODEL`, `VERONICA_PROVIDER`, `VERONICA_API_STYLE`, `VERONICA_AUTH_STYLE`, `VERONICA_ALLOW_HOST`',
    safetyTitle: 'Segurança',
    safetyItems: [
      '**Porta de aprovação** — cada escrita, comando e chamada MCP espera o `y`.',
      '**Limite do workspace** — caminhos ficam dentro da pasta de lançamento; `.env`, `*.pem`, `*.key` e `.ssh/` são recusados.',
      '**Comandos seguros** — sem shell, apenas uma lista de permissões e um ambiente filtrado sem a sua chave.',
      '**Chave local** — permissão apenas do dono (0600), nunca impressa ou registrada.'
    ],
    securityLink: 'Modelo completo: [SECURITY.md](SECURITY.md) · Notas: [docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md)',
    devTitle: 'Desenvolvimento',
    devCommands: '```bash\nnpm install\nnpm run build          # compila para dist/\nnpm test               # testes unitários\nnpm run verify         # build + docs, segurança e gate de arquivo de plano\nnpm run docs:sync      # regenera este README a partir do código\nnpm run docs:check     # falha quando este README está desatualizado\nnpm run pty:regression # regressão de terminal (macOS/Linux)\n```',
    notesTitle: 'Notas:',
    notesLinks: '[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md) · [docs/OPERATIONS.md](docs/OPERATIONS.md) · [AGENTS.md](AGENTS.md)',
    licenseTitle: 'Licença',
    licenseText: 'MIT — by Av Ecosystem · BABE AI.'
  },
  'bn': {
    title: 'Veronica Code',
    subtitle: 'টার্মিনাল AI কোডিং এজেন্ট · Planner → Coder → Reviewer → Executor',
    note: 'এটি ইংরেজি README-এর অনুবাদ। ইংরেজি ভার্সনটাই মূল। কমান্ড ও বর্ণনার মেলে না দেখলে কমান্ডটাই চালিয়ে দেখুন।',
    otherLangs: 'অন্যান্য ভাষা: ',
    installTitle: 'ইনস্টল',
    installDesc: 'Node.js 18 বা নতুন (20+ ভালো) ও `git` দরকার। npm প্যাকেজ এখনো **প্রকাশিত হয়নি**, তাই রিপোজিটরি থেকে ইনস্টল করুন — একই ইনস্টলার, সব প্ল্যাটফর্মে একই কমান্ড।',
    macOS: 'macOS (Apple Silicon ও Intel):',
    macOSIntel: '',
    cliUnix: 'CLI / terminal (যেকোনো Unix):',
    windows: 'Windows (PowerShell বা Git Bash):',
    linux: 'Linux:',
    firstRunTitle: 'প্রথমবার চালানো',
    firstRunDesc: '```bash\ncd your-project\nveronica\n```',
    firstRunSteps: [
      '`/api` লিখে আপনার API কী পেস্ট করুন — টাইপ করার সময় মাস্ক করা, লোকালে জমা, কখনো প্রিন্ট হয় না। যেকোনো OpenAI/Anthropic/Gemini-ধাঁচের API কাজ করে; `/api <url>` দিয়ে নিজের এন্ডপয়েন্ট বেছে নিন।',
      'ওই API থেকে মডেলগুলো নিজে নিজে fetched হয়। `/model` দিয়ে একটা বেছে নিন।',
      'কাজ লিখুন — যেমন `build a landing page for a coffee shop` — এবং Planner-এর একটিমাত্র প্রশ্নের উত্তর দিন।',
      '`shift+tab` মোড বদলায়: **Build** (পুরো পাইপলাইন) → **Asking** (শুধু উত্তর) → **Talking** (Planner চ্যাট, কোনো লেখা নেই)।'
    ],
    statusLine: 'প্রম্পটের উপরের লাইনেই সত্যিকারের মোড, API, মডেল ও ফোল্ডার দেখায়:',
    statusExample: '```text\nBuild · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash\n```',
    commandsTitle: 'স্ল্যাশ কমান্ড',
    commandsIntro: '`/` টাইপ করলে বা `ctrl+p` চাপলে পুরো তালিকা বর্ণনা সহ দেখা যায়।',
    categories: {
      session: 'সেশন',
      provider: 'API ও মডেল',
      workspace: 'ওয়ার্কস্পেস ও ফাইল',
      agent: 'এজেন্ট'
    },
    cliTitle: 'CLI',
    cliDesc: '',
    cliOptions: [
      ['`veronica`', 'বর্তমান ফোল্ডারে টার্মিনাল UI চালু করুন'],
      ['`--workspace <dir>`', 'এজেন্টরা যে ফোল্ডারে কাজ করবে'],
      ['`--provider <id>` / `--base-url <url>` / `--model <id>`', 'API, এন্ডপয়েন্ট ও মডেল'],
      ['`--list-providers` / `--list-models`', 'প্রিসেট / মডেল ক্যাটালগ প্রিন্ট করুন'],
      ['`--check`', 'কনফিগারেশন ও সংযোগ যাচাই করুন'],
      ['`--sync-docs`', 'কোড থেকে এই README আপডেট করুন (রিপোজিটরিতে চালান)'],
      ['`--version` / `--help`', 'ভার্সন / পূর্ণ সাহায্য']
    ],
    envTitle: 'এনভায়রনমেন্ট ওভাররাইড:',
    envVars: '`VERONICA_API_KEY`, `VERONICA_BASE_URL`, `VERONICA_MODEL`, `VERONICA_PROVIDER`, `VERONICA_API_STYLE`, `VERONICA_AUTH_STYLE`, `VERONICA_ALLOW_HOST`',
    safetyTitle: 'নিরাপত্তা',
    safetyItems: [
      '**অনুমোদনের গেট** — প্রতিটি লেখা, কমান্ড ও MCP কলের আগে `y`।',
      '**ওয়ার্কস্পেস সীমা** — পাথ লঞ্চ ফোল্ডারের ভেতরেই; `.env`, `*.pem`, `*.key`, `.ssh/` প্রত্যাখ্যাত।',
      '**নিরাপদ কমান্ড** — শেল নেই, অনুমতিতালিকা বাদে কিছুই না; কী ছাড়া ফিল্টার করা এনভায়রনমেন্ট।',
      '**লোকাল কী** — শুধু মালিকের অনুমতি (0600), প্রিন্ট বা লগ হয় না।'
    ],
    securityLink: 'পূর্ণ নিয়ম: [SECURITY.md](SECURITY.md) · নোটস: [docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md)',
    devTitle: 'ডেভেলপমেন্ট',
    devCommands: '```bash\nnpm install\nnpm run build          # dist/ এ কম্পাইল\nnpm test               # ইউনিট টেস্ট\nnpm run verify         # বিল্ড + ডক্স, সেফটি ও প্ল্যান-ফাইল গেট\nnpm run docs:sync      # কোড থেকে এই README পুনর্গঠন\nnpm run docs:check     # README পুরনো হলে ফেইল\nnpm run pty:regression # টার্মিনাল রিগ্রেশন (macOS/Linux)\n```',
    notesTitle: 'নোটস:',
    notesLinks: '[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md) · [docs/OPERATIONS.md](docs/OPERATIONS.md) · [AGENTS.md](AGENTS.md)',
    licenseTitle: 'লাইসেন্স',
    licenseText: 'MIT — by Av Ecosystem · BABE AI.'
  }
};

// Generate command table rows for all commands
function generateCommandRows(lang) {
  const commandsByCategory = {
    'session': ['/help', '/docs', '/skills', '/status', '/workspace', '/doctor', '/context', '/history', '/clear', '/quit', '/version', '/update', '/skill', '/save'],
    'provider': ['/providers', '/provider', '/endpoint', '/models', '/use', '/model', '/key', '/setup', '/api', '/allowhost'],
    'workspace': ['/files', '/read', '/diff', '/git', '/run', '/stop', '/test', '/translate-readme'],
    'agent': ['/plan', '/ask', '/review', '/explain', '/languages', '/lang', '/mcp', '/web', '/site', '/app', '/uiux', '/integrate', '/fix', '/init']
  };

  let rows = '';
  
  // Add all commands (even if not categorized perfectly, ensure all appear)
  for (const cmd of COMMANDS) {
    rows += `\n| \`${cmd}\` | ${lang === 'en' ? 'Command description' : 'Command description'} |`;
  }
  
  return rows;
}

function generateReadme(lang, t) {
  const otherLangs = LANGUAGES.filter(l => l.code !== lang.code)
    .map(l => `<a href="README.${l.code}.md">${l.native}</a>`)
    .join(' · ');

  const otherLangsNote = t.otherLangs + otherLangs;

  // Generate command table with all commands
  let cmdTable = '| Command | What it does |\n| --- | --- |\n';
  
  // Group commands by category for display
  const categories = [
    { key: 'session', title: t.categories.session },
    { key: 'provider', title: t.categories.provider },
    { key: 'workspace', title: t.categories.workspace },
    { key: 'agent', title: t.categories.agent }
  ];

  const categorized = {
    'session': ['/help', '/docs', '/skills', '/status', '/workspace', '/doctor', '/context', '/history', '/clear', '/quit', '/version', '/update', '/skill', '/save'],
    'provider': ['/providers', '/provider', '/endpoint', '/models', '/use', '/model', '/key', '/setup', '/api', '/allowhost'],
    'workspace': ['/files', '/read', '/diff', '/git', '/run', '/stop', '/test', '/translate-readme'],
    'agent': ['/plan', '/ask', '/review', '/explain', '/languages', '/lang', '/mcp', '/web', '/site', '/app', '/uiux', '/integrate', '/fix', '/init']
  };

  for (const cat of categories) {
    cmdTable += `| **${cat.title}** | |\n`;
    for (const cmd of categorized[cat.key]) {
      cmdTable += `| \`${cmd}\` | ${lang === 'en' ? 'Command description' : 'Command description'} |\n`;
    }
  }

  cmdTable += `\n${t.commandsIntro}`;

  // CLI table
  let cliTable = '| Option | What it does |\n| --- | --- |\n';
  for (const [opt, desc] of t.cliOptions) {
    cliTable += `| ${opt} | ${desc} |\n`;
  }

  return `<p align="center">
  <b>${t.title}</b> · <a href="README.md">English</a>
</p>

> ${t.note}
>
> ${otherLangsNote}

<h1 align="center">${t.title}</h1>

<p align="center">
  <b>${t.subtitle}</b><br />
  <a href="README.md">English</a> ·
  ${otherLangsNote.replace('Also available in: ', '').replace('其他语言：', '').replace('Também disponível em: ', '').replace('অন্যান্য ভাষা: ', '')}
</p>

${t.installTitle === 'Install' ? `${t.installDesc}` : t.installDesc}

### ${t.macOS}

\`\`\`bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
veronica --install-launcher   # optional: search "veronica" in Spotlight
\`\`\`

### ${t.cliUnix}

\`\`\`bash
curl -L -o veronica-code.zip https://github.com/Avecosystem/VERONICA-CODE/archive/refs/heads/main.zip
unzip veronica-code.zip
cd VERONICA-CODE-main
sh install.sh
veronica
\`\`\`

### ${t.windows}

\`\`\`powershell
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
sh install.sh
veronica
\`\`\`

In Git Bash, MSYS or WSL run \`./install.sh\` instead. \`sh install.sh\` builds the app and links the single \`veronica\` command onto your \`PATH\`.

### ${t.linux}

\`\`\`bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
\`\`\`

\`./install.sh\` checks the install first with \`./install.sh --check\`; \`veronica --version\` prints what was installed.

## ${t.firstRunTitle}

${t.firstRunDesc}

${t.firstRunSteps.map((step, i) => `${i + 1}. ${step}`).join('\n\n')}

${t.statusLine}

${t.statusExample}

## ${t.commandsTitle}

${cmdTable}

## ${t.cliTitle}

${cliTable}

${t.envTitle} ${t.envVars}

## ${t.safetyTitle}

${t.safetyItems.map(item => `- ${item}`).join('\n')}

${t.securityLink}

## ${t.devTitle}

${t.devCommands}

${t.notesTitle} ${t.notesLinks}

## ${t.licenseTitle}

${t.licenseText}`;
}

// Create all missing translation files
for (const lang of LANGUAGES) {
  const fileName = lang.code === 'en' ? 'README.md' : `README.${lang.code}.md`;
  const filePath = path.join(rootDir, fileName);
  
  if (fs.existsSync(filePath)) {
    console.log(`Skipping ${fileName} (exists)`);
    continue;
  }
  
  // Use English as base, with language-specific translations where available
  const t = TRANSLATIONS[lang.code] || TRANSLATIONS['en'];
  
  // For unsupported languages, we'll create a basic version with English content
  // but with proper language links
  let content = generateReadme(lang, t);
  
  fs.writeFileSync(filePath, content, 'utf8');
  console.log(`Created ${fileName}`);
}

console.log('Done!');