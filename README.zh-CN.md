<p align="center">
  <b>简体中文</b> · <a href="README.md">English</a>
</p>

> This is a translation of the English README. The English version is the
> source of truth. If a command and a paragraph disagree, run the command.
>
> Also available in: <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.bn.md">বাংলা</a>

<hr>
<h1 align="center">Veronica Code</h1>

<p align="center">
  <b>终端 AI 编码智能体 · Planner → Coder → Reviewer → Executor</b><br />
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

<hr>

Veronica Code 是一个终端编码智能体，采用严格的线性流水线，并且在每次更改之前都设有
人工审批关卡。

- **Planner → Coder → Reviewer → Executor。** 提问由 Planner 回答，到此为止。构建请求会先
  提出一个简短的问题，然后由 Planner 将一份 Markdown 计划文件写入 `.veronica/plans/`。
- **计划文件驱动整个工作流程。** Coder 必须在首次写入之前读取计划文件，并执行其中的
  每项任务；Reviewer 根据该文件检查结果；Executor 运行其验证命令并修复失败项。
  随着各阶段完成，应用会更新文件中的复选框和进度。
- **未经你的 `y` 确认，不会做任何更改。** 每次代码写入、命令执行和 MCP 调用都会先
  弹出审批对话框。计划文件是应用生成的产物，写入时不会弹出对话框。
- **一个工作区，任意 API。** 智能体只能操作启动时所在的文件夹。任何兼容 OpenAI、
  Anthropic 或 Gemini 的 API 均可使用；密钥始终保留在本地。

## 安装

需要 **Node.js 18 或更高版本**（推荐 20+）以及 `git`。使用
`node --version` 进行检查。npm 包尚未发布，因此请从源码安装；
以下命令会构建应用，并将单一的 `veronica` 命令链接到你的
`PATH` 中。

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

在 Apple Silicon 和 Intel 上的源码安装方式相同——不会下载任何预编译文件。

### Windows (PowerShell)

```powershell
git clone https://github.com/Avecosystem/VERONICA-CODE.git "$HOME\veronica-code"
Set-Location "$HOME\veronica-code"
npm install
npm run setup
```

在 Git Bash、MSYS 或 WSL 中，你可以改为运行 `./install.sh`。

### Linux (x64 或 arm64)

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git ~/veronica-code
cd ~/veronica-code
./install.sh
```

`./install.sh` 会运行 `npm install`、构建项目并执行 `npm link`。
`npm run setup` 完成构建和链接步骤——请先运行 `npm install`。使用
`veronica --version` 和 `veronica --help` 检查安装情况。

## 首次运行

```bash
cd ~/my-project
veronica
```

1. 使用 `/api` 添加密钥（任意提供商或端点），或运行 `/setup`。
2. 输入任务，例如 `build a landing page for a coffee shop`。
3. 回答 Planner 提出的一个问题。计划会保存到
   `.veronica/plans/`；Coder 会逐个提出文件——按 `y` 或 `n`。
4. Reviewer 检查计划，Executor 运行验证命令。

提示符上方的底部状态栏始终显示实际模式、API、模型和文件夹，例如：

```text
Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash
```

环境变量覆盖：`VERONICA_API_KEY`、`VERONICA_BASE_URL`、
`VERONICA_MODEL`、`VERONICA_PROVIDER`、`VERONICA_API_STYLE`、
`VERONICA_AUTH_STYLE`、`VERONICA_ALLOW_HOST`。

## 计划文件

每个构建请求都会在工作区中创建一个纯 Markdown 计划：

```text
.veronica/plans/<UTC-timestamp>-<slug>.md
```

该文件包含目标、任务清单（文件、操作、详情）、验证命令、阶段进度列表以及可选备注。Coder 必须在首次写入前 `read_file` 该文件，Reviewer 和 Executor 也会收到其路径。该文件供人和智能体自由阅读——没有固定模板，应用也不会将其解析回来。

## 按键与模式

| 按键 | 操作 |
| --- | --- |
| `Enter` | 发送提示 |
| `Shift+Tab` | 切换模式：**Build**（完整流水线）→ **Asking**（仅回答）→ **Talking**（Planner 聊天，不写入） |
| `Ctrl+P` 或 `/` | 打开命令面板 |
| `y` / `n` | 批准或拒绝待处理的文件写入、命令或 MCP 调用 |
| `Esc` | 关闭面板/选择器，或拒绝批准 |
| `Ctrl+G` | 聚焦侧边栏 |
| `Ctrl+C` | 取消正在运行的流水线；空闲时再次按下则退出 |
| `↑` / `↓`、鼠标滚轮、`PageUp` / `PageDown` | 滚动对话记录 |

## 斜杠命令

输入 `/` 或按 `Ctrl+P` 可浏览命令及其说明。

| 分组 | 命令 | 作用 |
| --- | --- | --- |
| **会话** | `/help` | 列出所有命令 |
| | `/skills` | 打开命令面板 |
| | `/status` | 显示提供商、模型、端点和文件夹 |
| | `/doctor` | 诊断配置和连接 |
| | `/context` | 估算会话上下文用量 |
| | `/history` | 显示最近的提示词 |
| | `/clear` | 清除对话记录 |
| | `/quit` | 退出 Veronica Code |
| | `/version` | 显示版本和运行时 |
| | `/setup` | 打开设置向导 |
| **提供商** | `/providers` | 列出支持的提供商预设 |
| | `/provider <id\|url> [style] [auth]` | 切换提供商、端点或传输格式 |
| | `/endpoint [url]` | 显示或设置 API 端点 |
| | `/models` | 搜索模型目录并选择一个 |
| | `/use <number\|id>` | 切换到目录中的模型 |
| | `/model [id]` | 更改模型 |
| | `/key` | 设置 API 密钥（存储在本地，绝不打印） |
| | `/api [provider\|url]` | 设置密钥；模型将自动为你选择 |
| | `/save` | 在本地保存提供商、端点和模型 |
| | `/allowhost <host>` | 信任某个主机以接收密钥 |
| **工作区** | `/workspace [path]` | 显示或切换工作文件夹 |
| | `/files [dir]` | 列出工作区文件 |
| | `/read <path>` | 显示工作区中的文件 |
| | `/diff` | 显示未提交的更改（只读 git） |
| | `/git <args>` | 运行只读 git 命令 |
| | `/run [command]` | 在本地运行项目并打印其地址 |
| | `/stop` | 停止本地预览 |
| | `/test` | 经批准后运行项目测试命令 |
| **智能体** | `/plan <task>` | 仅运行 Planner — 不进行代码写入 |
| | `/ask <question>` | 向模型提问 — 不使用工具 |
| | `/review [task]` | 让 Reviewer 对工作区进行检查 |
| | `/explain <path>` | 解释文件 |
| | `/languages` | 列出智能体能够编写的语言 |
| | `/lang <id\|auto>` | 为下一项工作指定语言 |
| | `/translate-readme [language]` | 翻译工作区的 README |
| | `/skill new\|install\|list\|remove` | 管理你自己的技能 |
| | `/mcp [list\|add\|remove\|tools]` | 管理 MCP 服务器 |
| **构建技能** | `/web <what the site is>` | 构建响应式 HTML/CSS/JS 网站 |
| | `/site <what the site is>` | `/web` 的别名 |
| | `/app <what the app does>` | 构建可运行的 Web 应用程序 |
| | `/uiux <what to improve>` | 审查并改进 UI/UX |
| | `/integrate <api and goal>` | 安全地连接外部 API |
| | `/fix <what is broken>` | 复现并修复错误 |
| | `/init` | 分析项目并编写 `AGENTS.md` |

## CLI 选项

| 选项 | 作用 |
| --- | --- |
| `veronica [options]` | 在当前文件夹中启动 TUI |
| `--workspace <dir>` | 代理可以操作的文件夹（默认：当前文件夹） |
| `--provider <id>` / `--base-url <url>` / `--model <id>` | 选择提供方、端点和模型 |
| `--api-style openai\|anthropic\|gemini` / `--auth-style bearer\|x-api-key\|api-key\|query` | 设置传输格式和凭据样式 |
| `--allow-host <host>` / `--save` | 信任某个主机 / 保存上述选项 |
| `--configure` / `--check` | 在无 UI 的情况下保存设置 / 验证配置和连接 |
| `--list-providers` / `--list-models` | 打印提供方预设 / 模型目录 |
| `--install-launcher` / `--remove-launcher` | 添加或移除 macOS Spotlight 启动器 |
| `--version` / `--help` | 打印版本 / 完整帮助 |

运行 `veronica --help` 查看完整的选项列表。

## 安全性

- **审批门控：** 文件写入、shell 命令和 MCP 调用均需等待 `y`。
  在某次运行中，一旦拒绝某个文件或命令，之后将不再询问。
- **工作区边界：** 路径在启动文件夹内解析；`..`、指向外部的符号链接
  以及敏感文件（`.env`、`*.pem`、`*.key`、`.ssh/…`）都会被拒绝。
- **安全命令：** 命令不通过 shell 执行，而是依据允许列表运行；
  子进程会获得经过过滤的环境，其中不包含你的 API key。
- **线性流水线：** 各阶段绝不回退。只有 Coder——以及修复阶段的
  Executor——可以编写代码，且始终通过提示词进行。
- **本地密钥：** 以仅所有者可访问的权限存储，绝不打印或写入日志。

有关完整模型，请参阅 [SECURITY.md](SECURITY.md)。

## 开发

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

`scripts/verify.py` 会针对构建后的应用检查 README 命令覆盖率、翻译是否
存在、安全性不变量以及计划文件流程。更多说明见
[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md)。

## 许可证

MIT — by Av Ecosystem · BABE AI.
