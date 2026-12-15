<p align="center">
  <b>简体中文</b> · <a href="README.md">English</a>
</p>

> This is a translation of the English README. The English version is the
> source of truth. If a command and a paragraph disagree, run the command.
>
> Also available in: <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.bn.md">বাংলা</a>

<hr>
<p align="center">
  <h1>Veronica Code</h1>
  <b>终端 AI 编程智能体 · Planner → Coder → Reviewer → Executor</b>
</p>

<p align="center">
  <a href="#什么是-veronica-code">概览</a> •
  <a href="#四智能体流水线">流水线</a> •
  <a href="#人工审批关卡">安全</a> •
  <a href="#安装">安装</a> •
  <a href="#首次运行">设置</a> •
  <a href="#使用-veronica-code">使用</a> •
  <a href="#提供商与模型">提供商</a> •
  <a href="#命令行选项">选项</a> •
  <a href="#配置">配置</a> •
  <a href="#开发">开发</a> •
  <a href="#速查表">速查表</a>
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

<hr>

## 1. 什么是 Veronica Code？

Veronica Code 是一款**仅限终端**的 AI 编程助手。它运行在你的 shell 中，支持
macOS、Linux 和 Windows，并且只做一件事：接收一个编程任务，并
通过固定的四智能体流水线处理，每一项变更之前都设有人工审批关卡。

- **没有网站。没有 Web 应用。没有桌面应用。没有额外的运行时。** 一个 Node.js
  进程，一个类似二进制程序的入口点，一个终端。
- **任意 API。** OpenRouter、OpenAI、Anthropic、Google Gemini —— 或任何支持 OpenAI chat-completions 格式的端点
  （Ollama、LM Studio、vLLM、
  Together、Groq、你自己的网关）。
- **任意模型。** 提供商自身的模型目录会在运行时获取，因此
  你永远不会被锁定在某一个模型上。
- **没有你的批准，什么都不会发生。** 智能体可以自由地读取、规划和审查。
  写入文件或运行命令需要在终端中明确输入 `y`。

> **上一个版本。** `v0.1.0` 是同一想法的 Rust 实现。
> 它仍可在 [`rust-v0.1.0`](https://github.com/Avecosystem/VERONICA-CODE/tree/rust-v0.1.0)
> 分支和 [v0.1.0 发布页面](https://github.com/Avecosystem/VERONICA-CODE/releases/tag/v0.1.0) 上获取。
> 当前的 `main` 分支是 Node.js + TypeScript 重写版本。

## 2. 四智能体流水线

```
        ┌──────────┐   ┌─────────┐   ┌──────────┐   ┌──────────┐
task →  │ Planner  │ → │  Coder  │ → │ Reviewer │ → │ Executor │
        └──────────┘   └─────────┘   └──────────┘   └──────────┘
            plan       file edits      critique     safe commands
```

该流水线是一个**严格的线性状态机**。不存在向后转移：Reviewer 不能将工作退回给 Coder，Executor 也不能重新规划。如果某个阶段失败，运行将停止并说明原因。

| 智能体 | 可以做 | **不可**做 |
| --- | --- | --- |
| **Planner** | 列出目录、读取文件、生成有序计划 | 写入文件、运行命令 |
| **Coder** | 读取文件、提议写入文件（每项都需要批准） | 运行命令 |
| **Reviewer** | 读取文件、报告缺陷和边界情况 | 写入文件、运行命令 |
| **Executor** | 读取文件、提议验证命令（每项都需要批准） | 写入文件 |

在某个阶段内，智能体可以在有限的轮次内使用工具，因此困惑的模型不会无限循环。

### Planner 是关口：只有实际工作才会走完整个流水线

在任何事情发生之前，Planner 会读取你的消息并判断这是什么类型的请求。它在同一轮次内作出回答，因此不需要额外的调用：

| 意图 | 你发送的内容 | 会发生什么 |
| --- | --- | --- |
| `answer` | 一个问题、一个问候、“解释一下这个” | **Planner 作出回答**，运行结束——Coder、Reviewer 和 Executor 会被标记为*已跳过* |
| `clarify` | 太模糊而无法规划的内容（“做点什么”） | Planner 会提出**一个**简短的问题然后停止 |
| `build` | “做一个网站”、“修复这个 bug”、“添加一个测试” | 完整的流水线会运行：计划 → 代码 → 审查 → 验证 |

因此，一条普通消息只需要**一次**模型调用，而不是四次，并且你要求的工作不会与三个智能体反复对你说“请描述一下任务”混在一起。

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

对于构建请求，Planner 还会交付一份**结构化计划**——目标、每个文件对应一个编号步骤，以及证明其可用的命令。Coder 实现的就是这份计划，Executor 验证的也是这份计划，因此计划和代码不会脱节。

Planner 的第一轮次比流水线其余部分有更短的超时限制（60 秒，一次重试）：如果某个提供商连一条消息都无法这么快读取，说明它已过载或太慢而无法使用，你会得到一个可读的错误，而不是几分钟的沉默。如果你想要更快的模型，`/model` 会打开目录。

## 3. 人工审批关卡

审批关卡就是产品本身。其他一切都只是便利功能。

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

- **文件写入**会先被提出、预览，然后才写入——采用原子方式
  （临时文件 + 重命名），因此中断的运行不会留下半个文件。
- **命令**会在*询问你之前*先对照允许列表进行检查，并且
  在**不使用 shell**的情况下执行。
- 拒绝某个提案不会中断流水线：智能体会收到被拒绝的通知并继续工作。

### 纵深防御

| 层 | 它阻止什么 |
| --- | --- |
| 工作区隔离 | `../` 路径遍历、根目录之外的绝对路径、逃逸出根目录的符号链接 |
| 敏感文件拒绝 | `.env`、`*.pem`、`*.key`、`.ssh/`、`.aws/`、服务账号文件 — 绝不读取、写入或向模型展示 |
| 命令允许列表 | `rm`、`curl`、`sudo`、`npm install`、`git push`、shell 元字符、参数中的 `..` |
| 无 shell 执行 | 命令直接启动，因此不存在命令链接和重定向 |
| 环境过滤 | 子进程只接收一个小型允许列表；API 密钥绝不会被继承 |
| 端点信任 | 凭据只会发送到内置提供商、回环地址，或你已确认的主机 |
| 重定向拒绝 | HTTP 客户端从不跟随重定向，因此受信任的主机无法将密钥弹到其他地方 |
| 退避重试 | 速率限制和瞬时网络错误不会导致 CLI 崩溃 |

查看 [SECURITY.md](SECURITY.md) 了解完整模型。

## 4. 安装

### 从 npm 安装（任意平台）

> **npm 包尚未发布。** `npm install -g veronica-code` 目前会失败——仓库里还没有这个包。一旦配置了 npm 令牌，发布任务会立即发布它。在那之前用下面两种方法之一：

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh          # 安装全局命令（macOS / Linux / Windows）
./install.sh --check  # 只检查，不安装
```

安装器只安装一个命令——`veronica`——并会安装 `bash` 和 `fish` 的补全。

### 从源码安装

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
npm install
npm run setup       # builds and links `veronica` globally
```

`npm run setup` 会运行 `npm run build` 和 `npm link`。之后，`veronica` 就可以在你的 `PATH` 中的任何位置使用。

### 系统要求

- **Node.js 18 或更高版本**（推荐 20+）。使用 `node --version` 检查。
- 无需其他任何东西。无需 Python、Docker 或 virtualenv。

### 平台说明

| 平台 | 说明 |
| --- | --- |
| **macOS** | 如果你是手动复制的启动器，请对其执行 `chmod +x`。未签名的下载可能需要执行 `xattr -d com.apple.quarantine /usr/local/bin/veronica`。 |
| **Linux** | 启动器是一个 `#!/usr/bin/env node` 脚本；请保留可执行位。 |
| **Windows** | `npm install -g` 可在 CMD、PowerShell 和 Git Bash 中使用。启动器是 `veronica.cmd`。 |

### 从 Spotlight 启动（macOS）

在 macOS 上你可以安装一个小小的 `.app` 包，它会在 Terminal 中打开这个工具：

```bash
veronica --install-launcher     # 写入 ~/Applications/Veronica Code.app
veronica --remove-launcher      # 再次移除它
```

之后 **Spotlight 就能找到它**：按 <kbd>⌘</kbd><kbd>Space</kbd>，输入 `veronica`，按
<kbd>Enter</kbd> — 欢迎框就会出现在眼前，文件夹的问题紧贴在它下方的横条里。这个包里不保存任何密钥或配置；它只是调用
你已经安装好的 `veronica`，所以删掉它不会改变别的东西。

启动器是**可选的**。在你运行 `--install-launcher` 之前，什么都不会写入你的机器；
而且这个开关只在 macOS 上有效 — 在 Linux 和 Windows 上它只会打印一句提示然后退出，
什么也不做。

## 5. 首次运行

### 我应该在哪里工作？

如果您在不带 `--workspace` 的情况下启动 `veronica`，应用会询问代理可以访问哪个文件夹 — 但**这个问题不会再占满整个界面**。欢迎框会先出现，带着吉祥物和大号字标，问题则紧贴在它下方的横条里：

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

选择 **1** 在您启动时所在的文件夹中工作。选择 **2** 输入一个路径（如果文件夹不存在，将在一次确认后创建）。所选文件夹会显示在顶栏、页脚**和提示卡片**中，因此输入框始终会显示下一个任务将访问哪个文件夹。之后可以使用 `/workspace` 切换，或者传入 `--workspace <dir>` 完全跳过此问题。

这条横条会比欢迎框先让出空间：它会缩到仍能回答的最少行数，而欢迎框会保留吉祥物和完整尺寸字标所需的二十行。

**不会在您背后创建任何东西。** Veronica Code 从不替您选择文件夹，也从不自行写入某个文件夹。每个新文件都要等待审批窗口——随之而来的每个**新文件夹**也一样：窗口会写出它将要创建的文件夹名称，因此您在同意之前能看到全部改动。应用没有自己偏好的位置，也不会擅自去动 `~/Desktop`；把工作放在您自己设备上任何您想要的位置即可。

启动该工具后会显示**欢迎框** — 一块圆角边框，风格与其他编程类 CLI 相同。框内吉祥物站在一侧，中间是斜杠标记，下方是彩色的大号 `VERONICA CODE` 字标（每一列都走过彩虹：从玫瑰色到橙色、琥珀、绿、青、蓝再到紫色），底部则是几行小信息 — API、模型和模式。顶栏保持在上方，提示卡片保持在下方，整块屏幕读起来是一个整体：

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

吉祥物就是 `assets/veronica-mascot.png` 那张图。终端无法显示 PNG，所以图片被转换成**半块字符** — 一个字符格承载两个像素，上半格用前景色，下半格用背景色。转换由一个已提交的脚本完成（`node scripts/render-mascot.mjs assets/veronica-mascot.png 10`），绝不在运行时进行：2.3 MB 的 PNG 不进 npm 包，只有生成的小网格会被发布。

这个框会**适应终端而不是撑破它**。最先被舍弃的是吉祥物（它最高），然后是模型备注，然后是版权行，最后才是信息行；大号字标是最后才被放弃的 — 宽终端上一行，中等终端上叠成两个词，窄终端上是一个普通的彩色名称。任何一行都不会换行，因为一旦换行，提示卡片就会被挤出屏幕。

**没有会阻塞流程的向导**。输入 `/api`，粘贴密钥，工具会为您选择一个模型 — 然后打开您的 API 目录，以便您选择另一个模型：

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

密钥本身就说明了是哪个 API 签发的 — `nvapi-…` 是 NVIDIA NIM，`sk-or-v1-…` 是 OpenRouter，`sk-ant-…` 是 Anthropic，`hf_…` 是 Hugging Face。Veronica Code **在本机**读取该前缀，并把自身指向对应的 API，因此您看到的模型和标题中的名称都属于签发这把密钥的 API。若密钥没有说明自己来自哪里，绝不会被猜测 — 应用会主动询问（见 [从密钥读出 API](#从密钥读出-api)）。

标题沿用启动横幅的同一个标记：名称以**彩虹色**、按标题的大小书写，其下一行标明真正在用的 API。

密钥存储在平台原生配置目录中，权限为**仅所有者权限 (0600)**。它绝不会被打印、记录，也绝不会发送到您未确认的主机。

想要引导式版本？`/setup` 会打开完整向导 — 在存储任何内容之前，先完成提供商、密钥、端点、模型和连接测试。

| 首次运行 | 输入内容 |
| --- | --- |
| 快速方式（推荐） | `/api` → 粘贴密钥 → 为您选择模型 |
| 指定提供商 | `/api anthropic` → 粘贴密钥 → 为您选择模型 |
| 引导式向导 | `/setup` → 提供商 → 密钥 → 端点 → 模型 → 测试 |

您可以随时更改模型：`/models` 会打开您的 API 目录并带有搜索字段，`/use 3` 按编号选择一个模型，`/model <id>` 直接设置模型。

### 模型选择器

`/models`（以及不带参数的 `/model`）会打开当前配置的 API 的目录：

- 标题会显示 **API 的名称和模型总数**；
- 输入内容会过滤列表 — 匹配数量会显示在总数旁边；
- `↑` / `↓` 移动，`Enter` 选择，`Esc` 关闭选择器并保留当前模型；
- 所选模型会写入配置文件，因此下一个会话将使用该模型启动。

输入框下方的卡片始终显示**真实的 API**、**实际发送的模型**以及**任务将访问的文件夹** — `Build · project · openai/gpt-4o-mini · OpenRouter`。对于不是已知提供商的端点，则会显示其主机：`Build · project · my-model · api.example.com`。

## 6. 使用 Veronica Code

TUI 是一个单屏界面，包含四个区域和一个浮动提示框：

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

- **顶栏** — 名称、模式、实时状态、API、模型和工作区。
- **流水线条** — `Planner › Coder › Reviewer › Executor`，当前活动阶段会旋转，已完成的阶段会变绿。第二行显示**正在运行阶段的实时活动**，因此无需滚动即可看到智能体的工作。
- **记录区** — 每一行都标有其来源（`you`、`planner`、`tool`、表示批准的 `▲`、表示成功的 `✓`）。长回答会逐行显示，窗格始终保持末尾可见。每次文件写入都会打印其**绝对路径**，最终摘要也会重复该列表，因此创建的文件总能找到。
- **提示卡片** — 带橙色强调条的输入框，以及模式、文件夹、模型和 API 名称。
- **提示与页脚** — 当前状态对应的按键、工作区和版本。
- **侧边栏**（仅宽终端）— 会话、流水线、上下文、本次运行更改的文件和提供商。

布局在绘制前会先进行测量，因此提示卡片和审批对话框永远不会被推到终端底部之外。每个区域都会将文本截断至其可用宽度，而不是换行，启动画面也会自适应：宽屏上显示一个大横幅，中等宽度时将两个单词上下堆叠在中间，窄屏上则只显示纯名称。

### 模式

| 模式 | 行为说明 |
| --- | --- |
| **Build** | 完整流水线：规划 → 编码 → 审查 → 运行测试——但仅适用于真正要求执行工作的请求；问题由 Planner 回答 |
| **Ask** | 一次回答，不使用工具，不写入也不运行任何内容 |
| **Plan** | 仅使用 Planner——只生成计划，不写入文件，也不执行命令 |

`Shift+Tab` 可切换模式；提示卡片始终显示当前激活的模式。

### 快捷键

| 按键 | 操作 |
| --- | --- |
| `Enter` | 发送提示 / 确认字段 |
| `/` 或 `Ctrl+P` | 打开命令面板 |
| `Tab` | 补全所选命令 |
| `↑` / `↓` | 浏览提示历史记录（以及命令面板） |
| `←` / `→` | 在提示中移动光标 |
| `Ctrl+U` | 清空提示 |
| `Ctrl+A` / `Ctrl+E` | 跳转到提示的开头 / 结尾 |
| `PageUp` / `PageDown` | 滚动记录区 |
| `Shift+Tab` | 切换模式（Build → Asking → Talking） |
| `Ctrl+C` | 取消正在运行的流水线（空闲时再次按下可退出） |
| `y` / `n` | 批准或拒绝待处理的文件写入或命令 |

### 斜杠命令（技能）

输入 `/` 或按 `Ctrl+P` 打开命令面板。每个命令都附有一行说明。

| 分组 | 命令 |
| --- | --- |
| **会话** | `/help` `/skills` `/status` `/doctor` `/context` `/history` `/clear` `/quit` `/version` `/setup` `/skill` |
| **提供商** | `/providers` `/provider` `/endpoint` `/models` `/use` `/model` `/key` `/api` `/save` `/allowhost` |
| **工作区** | `/workspace` `/files` `/read` `/diff` `/git` `/run` `/test` |
| **智能体** | `/plan` `/ask` `/review` `/explain` |
| **构建技能** | `/web` `/site` `/app` `/uiux` `/integrate` `/fix` `/init` |
| **自定义** | 你编写或安装的每个技能，按其名称列出 |

| 命令 | 功能说明 |
| --- | --- |
| `/status` | 提供商、模型、端点、传输格式、工作区和配置路径 |
| `/doctor` | 检查配置、主机信任状态和连接 |
| `/providers` | 列出所有内置提供商预设 |
| `/provider <id\|url> [style] [auth]` | 切换提供商、端点、传输格式和凭据样式 |
| `/endpoint [url]` | 显示或设置 API 端点 |
| `/models` | 打开 API 的模型目录——显示总数、搜索框和列表 |
| `/use <n\|id>` | 按编号（来自 `/models`）或按 id 切换模型 |
| `/model [id]` | 打开目录，或在给出 id 时直接设置模型 |
| `/api [provider]` | **简便方式**——提示输入密钥、保存密钥并选择模型 |
| `/key` | 设置 API 密钥（掩码显示、本地存储、永不打印） |
| `/setup` | 打开完整的设置向导（提供商、密钥、端点、模型、测试） |
| `/save` | 在本地保存提供商、端点和模型 |
| `/allowhost <host>` | 确认信任某个主机，以便向其发送密钥 |
| `/workspace [path]` | 显示或切换智能体工作所在的文件夹（不带参数时打开选择器） |
| `/web <what>` | 预装简报：构建一个完整的响应式网站 |
| `/site <what>` | `/web` 的别名 |
| `/app <what>` | 构建一个完整可用的 Web 应用 |
| `/uiux <what>` | 审查并改进当前项目的 UI/UX |
| `/integrate <api>` | 连接外部 API，密钥保存在服务器端 |
| `/fix <what>` | 复现并修复当前项目中的 bug |
| `/init` | 分析仓库并为智能体编写 `AGENTS.md` |
| `/files [dir]` | 列出工作区中的文件 |
| `/read <path>` | 显示工作区中的某个文件 |
| `/diff` | 显示未提交的更改（只读 git） |
| `/git <args>` | 运行只读 git 命令 |
| `/run <command>` | 在审批提示**之后**运行允许列表中的命令 |
| `/test` | 在审批提示后运行项目的测试命令 |
| `/plan <task>` | 仅运行 Planner 智能体 — 不写入 |
| `/ask <question>` | 向模型提问 — 不使用工具，不做更改 |
| `/review [task]` | 对当前工作区运行 Reviewer 智能体 |
| `/explain <path>` | 解释工作区中的某个文件 |
| `/skill new\|install\|list\|remove` | 管理你自己的技能（见下文） |

涉及文件系统访问或运行命令的技能与智能体遵循相同的策略，并经过相同的审批门控。

### 你自己的技能

技能是一个包含名称和指令的小型 markdown 文件。你可以编写一个，或下载一个，它就会成为一个可通过其名称运行的命令。

```
/skill new deploy
created …/veronica-code/skills/deploy.md
Edit the file, then run it with /deploy.
```

支持两种格式 — 带 front matter 的 markdown，或纯 JSON：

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

| 命令 | 功能 |
| --- | --- |
| `/skill new <name>` | 在你的全局技能文件夹中创建一个模板 |
| `/skill install <path\|https-url>` | 从文件或下载中复制一个技能 |
| `/skill list` | 显示你自己的技能 |
| `/skill remove <name>` | 删除其中一个 |

存放位置：

| 范围 | 位置 |
| --- | --- |
| 全局（所有项目） | `<config dir>/skills/` |
| 项目（仅当前文件夹） | `<workspace>/.veronica/skills/` |

项目技能优先于同名的全局技能。下载仅限于 `https://`，文件大小不得超过 256 KB，且名称必须为纯小写单词 — 这样下载的技能就无法夹带意外内容。你的技能会注册到与内置技能相同的注册表中：它们会出现在命令面板中、`/help` 中，并可通过名称运行。

### 预装的构建技能

这些技能随每次安装一同提供，因此全新会话无需长篇说明即可构建出真实可用的东西：

| 技能 | 它给流水线的简报 |
| --- | --- |
| `/web <idea>` | 一个完整的响应式网站：语义化 HTML、现代 CSS、无障碍 JS、真实内容、无占位符 |
| `/app <idea>` | 一个完整的 Web 应用：加载/空/错误状态、经过验证的表单、持久化数据、服务器端机密 |
| `/uiux <focus>` | 读取现有 UI，指出真正的问题，然后实施修复 |
| `/integrate <api>` | 用于密钥的服务器端代理、经过验证的请求、超时处理、回退状态 |
| `/fix <bug>` | 从代码复现问题，做出最小的正确更改，并验证 |
| `/init` | 读取仓库，并编写包含真实命令和约定的 `AGENTS.md` |

它们通过正常的四智能体流水线运行，因此审批门控仍适用于每次写入。这些简报要求在一次运行中完成**完整**的第一版；完善工作在它能运行之后再进行。

### 项目说明和 `@file` 提及

在第一轮对话之前，每个智能体都会按以下顺序读取项目自身的说明文件：

1. `AGENTS.md`
2. `VERONICA.md`
3. `.veronica/instructions.md`

在其中写明构建命令、测试命令以及模型应遵循的约定。`/init` 会为你生成第一个文件。文本通过与其他所有文件相同的工作区保护机制读取，因此符号链接无法引入文件夹之外的文件。

在提示词中的任意位置输入 `@src/App.tsx`，即可将该文件的内容附加到任务中。最多附加五个文件，每个文件截断为 12,000 个字符；同样适用相同的路径规则（不包含机密文件，不允许逃逸出工作区）。

## 7. 提供商与模型

Veronica Code 不关心你与谁对话。它支持 **三种线格式** 和
**四种附加凭据的方式**，并内置了人们实际使用的提供商预设。

| 线格式 | 请求 | 响应 |
| --- | --- | --- |
| `openai` | `POST /chat/completions` | `choices[0].message.content` |
| `anthropic` | `POST /messages` | `content[].text` |
| `gemini` | `POST /models/{model}:generateContent` | `candidates[0].content.parts[].text` |

| 凭据样式 | 密钥的发送方式 |
| --- | --- |
| `bearer` | `Authorization: Bearer …` |
| `x-api-key` | `x-api-key: …`（或 Gemini 使用的 `x-goog-api-key`） |
| `api-key` | `api-key: …` |
| `query` | `?key=…` |

| 预设 | 端点 | 格式 | 凭据 |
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
| Ollama | `http://127.0.0.1:11434/v1` | openai | bearer（可选） |
| LM Studio | `http://127.0.0.1:1234/v1` | openai | bearer（可选） |
| Custom | *你的端点* | 三种格式中的任意一种 | 四种方式中的任意一种 |

不在列表中的任何提供商仍然可用——选择 **Custom** 并指定
格式和凭据样式：

```bash
veronica --provider custom \
     --base-url https://my-gateway.internal/v1 \
     --api-style anthropic --auth-style bearer \
     --model my-model --configure
```

或在 TUI 内：

```
/provider https://my-gateway.internal/v1 anthropic bearer
```

未指定格式和凭据样式时，会根据 URL 自动检测；如果粘贴的 URL 仍包含操作路径
（`…/v1/chat/completions`），则会进行规范化。如果第一种端点形式返回 404，
客户端会追加 `/v1` 后重试，因此 `https://host` 和
`https://host/v1` 都可用。没有模型目录的提供商只会发出警告，而不是错误——使用 `/model <id>` 设置模型 ID。

Gemini 的密钥通过请求头发送，绝不作为查询参数发送，因此不会泄露到访问日志或 `Referer` 请求头中。

切换提供商或模型是即时生效的，无需重启。API 的模型目录直接从 API 本身获取，因此始终显示
*你的*账户可用的模型：

```
/models
╭────────────────────────────────────────────────────────────────────────────╮
│ models OpenRouter  431 total                                                 │
│ search gpt▌                                                                  │
│ ❯ gpt-4o-mini                          128k                                   │
│   gpt-4.1-mini                         128k                                   │
╰────────────────────────────────────────────────────────────────────────────╯
```

输入即可搜索，使用 `↑` / `↓` 移动，按 `Enter` 使用该模型，按 `Esc` 保留当前模型。旧的编号列表仍然可用：`/use 3` 会选择目录中的第三个模型。

**自定义**端点需要确认一次，因为凭据绝不应发送到你未选择的主机：

```bash
veronica --allow-host my-gateway.internal
# or
export VERONICA_ALLOW_HOST=my-gateway.internal
# or inside the TUI
/allowhost my-gateway.internal
```

环回地址（`127.0.0.1`、`localhost`）会被自动信任，因此本地模型无需任何额外繁琐步骤即可使用。

### 从密钥读出 API

大多数提供商把自己的服务名直接写在密钥里：

| 密钥开头 | 对应的 API |
| --- | --- |
| `nvapi-` | NVIDIA NIM |
| `sk-or-v1-` | OpenRouter |
| `sk-ant-` | Anthropic |
| `sk-proj-`、`sk-svcacct-` | OpenAI |
| `gsk_` | Groq |
| `hf_` | Hugging Face |
| `csk-` | Cerebras |
| `xai-` | xAI |
| `pplx-` | Perplexity |
| `aiza` | Google Gemini |

当您粘贴这样的密钥时，应用会在**本地**读取该前缀（不会有任何请求离开本机），并切换到该 API：端点、模型列表和标题中的名称都跟着密钥走：

```
/api
└─ Paste your API key. It is masked while you type, stored locally and never printed.
   ▌ API key for NVIDIA NIM: ••••••••••••••••••••••••••
   ✓ This key belongs to NVIDIA NIM — the app switched to it.
```

两条规则让它保持安全：

- **没有说清楚来源的密钥绝不会被猜测。** 许多提供商共用普通的 `sk-…` 前缀，因此应用不会替您挑选其中之一，而是会询问。在密钥提示框打开时按 `Ctrl+G` 可打开提供商列表 — 您已经粘贴的密钥会保留。
- **密钥绝不会发往您没有选择的主机。** 检测只是本机上的前缀检查，绝不会拿您的凭据去试探十几个提供商。

如果 API 拒绝了密钥，旧 API 的模型列表会立即清空，应用会说明是哪个 API 拒绝了它，并打开提供商列表，因此其他 API 的模型绝不会留在屏幕上。

### 路由器：一把密钥如何变成一次请求

“这是哪个 API、该怎么和它说话”——所有这些都集中在一个模块里：`src/llm/router.ts`。它是纯内存的——没有数据库，磁盘上没有缓存，也没有能活过进程的状态。

| 步骤 | 发生什么 |
| --- | --- |
| **密钥检查** | 密钥的前缀在**本机**读取：`nvapi-` → NVIDIA NIM，`sk-ant-` → Anthropic，`sk-or-v1-` → OpenRouter，`gsk_` → Groq，`hf_` → Hugging Face，`aiza` → Gemini，等等。前缀表与提供商预设合并，因此注册表同时知道 **base URL**、**线路格式**，以及凭据放进哪个**请求头**。 |
| **回退** | 没有说明自己来自哪个服务的密钥会被视为 **OpenAI 兼容**，并在**您选择的**端点上验证：路由器请求 `/models` 和 `/v1/models`，采用带有模型的那份回应。密钥绝不会被撒向一串主机去看谁应答——只有一个端点，就是正在使用的那个。如果该端点拒绝密钥，提供商列表就会打开。 |
| **并行获取** | 同一个端点的两种目录形态会**同时**请求，因此发布 `/v1/models` 的提供商不必先等 `/models` 的尝试失败。 |
| **归一化** | `data`、`models`、`result`、`items`、裸数组、`models/<id>` 名称、五种不同字段名下的上下文窗口——每一种回应都会变成同一种模型条目列表，因此选择器永远不必知道是谁发布的。 |

路由器从不凭空编造：提供商没有公布的模型 id、名称或上下文窗口，就不会出现在屏幕上。

## 8. 命令行选项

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

出于刻意设计，**没有 `--api-key` 选项**：命令行中的密钥会进入 shell 历史记录和进程列表。请使用向导、`/key` 或环境变量：

```bash
VERONICA_API_KEY='…' veronica --provider openrouter \
  --base-url https://openrouter.ai/api/v1 \
  --model openai/gpt-4o-mini --configure
```

`--configure` 会将密钥以 `0600` 模式写入平台配置文件，且从不打印该密钥。

## 9. 配置

| 平台 | 位置 |
| --- | --- |
| macOS | `~/Library/Application Support/veronica-code/config.json` |
| Linux | `$XDG_CONFIG_HOME/veronica-code/config.json`（或 `~/.config/…`） |
| Windows | `%APPDATA%\veronica-code\config.json` |

该文件保存提供商、端点、模型、已确认的主机和 API 密钥。它以 `0600` 模式创建。

### 环境变量

| 变量 | 用途 |
| --- | --- |
| `VERONICA_API_KEY` | API 密钥（优先于已存储的值） |
| `VERONICA_PROVIDER` | `openrouter`, `openai`, `anthropic`, `gemini`, `custom` |
| `VERONICA_BASE_URL` | 端点 |
| `VERONICA_MODEL` | 模型 ID |
| `VERONICA_ALLOW_HOST` | 以逗号分隔的已确认主机列表 |
| `VERONICA_LOG_LEVEL` | `debug`, `info`, `warn`, `error` |

优先级：**命令行 → 环境变量 → 配置文件 → 提供商默认值。**

## 10. 开发

```bash
npm install
npm run build       # tsc → dist/
npm test            # build + unit tests
npm run typecheck   # tsc --noEmit
```

### 项目结构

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

### 测试

```bash
npm test
```

这些测试套件覆盖命令策略、路径包含与符号链接逃逸、敏感文件拒绝、端点信任、环境过滤、智能体 JSON 解析器、流水线仅向前转换、提供商适配器（全部三种线格式和全部四种凭据样式）、技能注册表、你自己的技能、预装的构建简报、工作区选择器规则、字标、模型选择器、经测量的布局（每个区域都能适配，即使在 20×8 以及调整大小期间）以及防止布局换行的文本适配。

界面本身是在真实终端上验证的，而不是使用模拟：一个 PTY 测试框架驱动已构建的 CLI 对接本地伪造提供商，并对原始字节流进行断言。它覆盖审批门禁的两个方向（批准时写入文件并运行命令，拒绝时不写入任何内容）、使用掩码密钥的 `/api` 流程、可搜索的模型选择器（打开、计数、搜索、选择、持久化、重新打开）、130×40 下的启动画面以及 40×24 的窄布局。另一项单独的测量会在命令面板中输入内容，并比较每次按键前后渲染的行，这正是发现命令面板闪烁并证明其已修复的方法。

### 翻译

英文 README 是权威来源。翻译文件位于其旁边：

| 语言 | 文件 |
| --- | --- |
| 英语 | [`README.md`](README.md) |
| 简体中文 | [`README.zh-CN.md`](README.zh-CN.md) |
| 巴西葡萄牙语 | [`README.pt-BR.md`](README.pt-BR.md) |
| 孟加拉语 | [`README.bn.md`](README.bn.md) |

要添加另一种语言，请使用已配置的模型：

```bash
npm run translate-readme -- --lang zh-CN
npm run translate-readme -- --lang pt-BR --force
npm run translate-readme -- --all
```

该脚本按顶级标题拆分 README（从不在代码围栏内部拆分），翻译每个分块，验证代码围栏和标题的数量未发生变化，并原子地写入结果。它从不打印 API 密钥。已知的语言代码位于 `scripts/translate-readme.mjs` 的顶部。

### 为何采用这种结构

[`docs/HYBRID-NOTES.md`](docs/HYBRID-NOTES.md) 记录了对 [opencode](https://github.com/anomalyco/opencode)、[Kimi Code](https://github.com/MoonshotAI/kimi-code) 和 [DeepSeek Coder](https://github.com/deepseek-ai/deepseek-coder) 的研究内容、采纳了哪些想法以及刻意舍弃了哪些想法。[`SECURITY.md`](SECURITY.md) 是工作区选择、审批门禁和端点规则背后的威胁模型。

### 交互式冒烟测试

单元测试无法按键。在装有 `expect` 的 macOS 或 Linux 上，以下命令会在真实伪终端中驱动构建后的 UI：

```bash
npm run build
work=$(mktemp -d)
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" current
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" skip
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" typed "$work/project"
```

它验证：不带 `--workspace` 时会出现选择器；“使用此文件夹”会到达提示符；输入的路径会显示在提示卡片中；`--workspace` 会跳过该问题；`ctrl+c` 能干净退出。

### 实时自检

单元测试证明逻辑正确；自检证明**你的**配置无误：

```bash
npm run selftest
```

它会读取已存储的配置（密钥保持隐藏），检查端点信任，获取模型目录，向模型提出一个问题，然后在一次性临时目录中运行**完整的四智能体流水线**——包括审批门禁和 Coder 提出的文件。它会打印 `passed/total checks passed`，如果有任何问题则以非零状态退出。

---

## 11. 速查表

### 11.1 你实际会执行的任务

| 我想… | 这样做 |
| --- | --- |
| 全局安装它 | `./install.sh` —— npm 包尚未发布 |
| 从此仓库安装它 | `npm install && npm run setup` |
| 启动 UI | `veronica` |
| 从 Spotlight 启动（macOS） | `veronica --install-launcher` — 然后在 Spotlight 中输入 `veronica` 并回车 |
| 添加 API 密钥（简便方法） | 在 TUI 中输入 `/api` → 粘贴密钥 → 系统会为你选择模型 |
| 打开完整的设置向导 | 在 TUI 中输入 `/setup` |
| 更改模型 | `/model` 打开选择器（搜索 + 回车），`/model <id>` 直接设置，`/use <n>` 选择第 n 个模型 |
| 提问而不触碰你的文件 | 直接输入即可 — Planner 会回答，Coder 不会启动 |
| 要求构建某些内容 | “在这个文件夹中创建一个 BMW 网站” — 完整流水线将运行，每次写入都会请求批准 |
| 确保整个系统正常工作 | `npm run selftest` |
| 仅检查配置和连接 | `veronica --check` |
| 切换到其他提供商 | `veronica --provider anthropic --base-url https://api.anthropic.com/v1 --api-style anthropic --auth-style x-api-key --configure` |
| 存储密钥 | `VERONICA_API_KEY='…' veronica --provider openrouter --configure`，或在 TUI 中输入 `/api` |
| 查看有哪些模型 | `veronica --list-models`，或在 TUI 中输入 `/models` 在目录中搜索 |
| 查看有哪些提供商 | `veronica --list-providers`，或 `/providers` |
| 编写你自己的技能 | `/skill new deploy` → 编辑文件 → 运行 `/deploy` |
| 下载技能 | `/skill install https://example.com/skill.md` → 按名称运行它 |
| 仅规划，不做任何更改 | `/plan add a health endpoint`（或 `Shift+Tab` → **Plan**） |
| 不使用工具提问 | `/ask how does the retry work?` |
| 审查工作区 | `/review` |
| 运行项目的测试 | `/test` — 它会先请求批准 |
| 检查工作区 | `/files`、`/read src/config.ts`、`/diff`、`/git status` |
| 将文件读取给模型 | 智能体自己会完成；Planner 会先查看再规划 |
| 取消正在运行的流水线 | `Ctrl+C` |
| 退出 | `/quit`，或按两次 `Ctrl+C` |

### 11.2 重要的命令

| 命令 | 作用 |
| --- | --- |
| `npm run build` | 清理 → `tsc` → `dist/` |
| `npm test` | 构建 + 单元测试套件 |
| `npm run selftest` | 构建 + 使用你已存储的密钥和提供商进行实时测试 |
| `npm run typecheck` | 仅检查类型，不生成输出 |
| `npm run setup` | 构建 + `npm link` → 将 `veronica` 放到你的 `PATH` 中 |
| `node dist/src/index.js --check` | 配置 + 端点信任 + 连接 |

### 11.3 重要的代码

| 文件 | 为什么重要 |
| --- | --- |
| `src/agents/orchestrator.ts` | 核心。`PIPELINE` 定义顺序，`canTransitionTo` 使其只能向前推进，`runAgent` 是有界工具循环，而 `writeFile` / `runShellCommand` 是仅有的会触碰本机的代码 — 两者都会先调用安全关卡。 |
| `src/agents/types.ts` | `parseAgentTurn` — 容错解析器，能够理解模型实际返回的内容。 |
| `src/agents/prompts.ts` | 每个阶段一个系统提示词；这里定义了每个智能体允许使用的工具。 |
| `src/safety/paths.ts` | 工作区隔离和敏感文件拒绝。工作区之外的任何内容都无法被读取或写入。 |
| `src/safety/commands.ts` | 命令允许列表。不在列表中的命令永远不会到达批准提示。 |
| `src/safety/endpoint.ts` | 端点信任 — 密钥只会发送到已知主机、回环地址，或你已确认的主机。 |
| `src/safety/env.ts` | 传递给子进程的小型环境允许列表，确保密钥永远不会被继承。 |
| `src/llm/client.ts` | 超时、带退避的重试、拒绝重定向以及 `/v1` 回退。 |
| `src/llm/providers.ts` | 三种线格式 × 四种凭据样式。这正是“任意 API”得以实现的原因。 |
| `src/config.ts` | 提供商预设、优先级规则以及权限为 `0600` 的配置文件。 |
| `src/ui/App.tsx` | TUI 的唯一输入所有者；布局会先测量再绘制。 |
| `src/ui/skills.ts` | 一个注册表，为命令面板、`/help` 和分发器提供数据 — 新命令只需在一个地方添加。 |
| `src/ui/userSkills.ts` | 你自己的技能：安全地加载、创建、安装和移除它们。 |
| `src/ui/logo.ts` | 块状字标以及从橙色到玫瑰色的颜色渐变。 |
| `src/ui/components/Splash.tsx` | 欢迎框：吉祥物、斜杠、大号字标以及 API/模型/模式 — 全部先规划再绘制。 |
| `src/launcher/macApp.ts` | macOS 上的 Spotlight 启动器：写入和移除 `.app` 包。 |
| `src/llm/modelPicker.ts` | 当密钥到达时，为你选择模型。 |
| `src/ui/components/ApprovalModal.tsx` | 审批对话框；`approvalModalRows()` 使其保持在屏幕范围内。 |
| `src/tools/exec.ts` | 无 Shell 执行：命令直接启动，因此不存在链式调用和重定向。 |
| `src/tools/fsTools.ts` | 原子写入（临时文件 + 重命名）。 |
| `scripts/selftest.mjs` | 实时自检测试 — 它验证你的密钥、你的提供商以及整个流水线是否正常工作。 |

### 11.4 代码从不违反的规则

1. 流水线是**仅向前**的：Planner → Coder → Reviewer → Executor，不存在
   向后转换，失败会附带原因停止运行。
2. **只有 Coder 写入文件。只有 Executor 运行命令。** 其他两个阶段是只读的。
3. **未经明确的 `y`，不会写入或运行任何内容。** 被拒绝的提案不会中断运行
   — 智能体会收到被拒绝的通知并继续执行。
4. **每个路径都保持在工作区内**，敏感文件（`.env`、
   `*.pem`、`*.key`、`.ssh/`、`.aws/`）永远不会被读取、写入或显示。
5. **密钥永远不会进入日志、子进程或未经确认的主机**，
   也不会被打印回显给你。
6. **只有构建请求才会运行 Coder。** Planner 在其第一轮中决定意图；问题或问候由 Planner 回答，其余阶段被标记为 *已跳过*
   — 它们绝不会被其他任何机制静默跳过。

### 11.5 循环，用代码表示

审批门控 — 该工具可以安全运行的原因：

```ts
// src/agents/orchestrator.ts
this.emitEvent({type: 'approval', request});
const approved = await this.gate.request(request);   // the human says yes or no
this.emitEvent({type: 'approval-resolved', request, approved});
if (!approved) return 'DENIED: the user declined this change. Continue without it.';
```

线性流水线：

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

### 11.6 出错时怎么办

| 症状 | 修复方法 |
| --- | --- |
| "the endpoint is not trusted" | `veronica --allow-host <host>` 或 `/allowhost <host>` |
| "no model catalogue" | 提供商没有 `/models` 端点 — 使用 `/model <id>` 设置 id |
| 首次调用时出现 404 | 客户端已使用 `/v1` 重试；如果仍失败，请检查 URL |
| 401 / 403 | 该端点的密钥错误 — 使用 `/api` 替换 |
| 审批对话框不可见 | 调整终端大小：布局是经过测量的，而不是猜测的 |
| 模型似乎陷入循环 | 每个阶段都有轮次预算；阶段会停止并报告其发现 |
| 命令被拒绝 | 它不在允许列表中 — 请自行运行 |
| 文件被拒绝 | 它位于工作区之外，或它是敏感文件 |

---

<p align="center">
  <b>By AV Ecosystem</b>
</p>

<hr>

## 许可证

MIT — 见 [LICENSE](LICENSE)。

## 引用

```bibtex
@software{veronica_code,
  title  = {Veronica Code: a terminal AI coding agent with a linear four-agent pipeline},
  author = {{AV Ecosystem}},
  year   = {2026},
  url    = {https://github.com/Avecosystem/VERONICA-CODE}
}
```

## 联系方式

- 仓库：<https://github.com/Avecosystem/VERONICA-CODE>
- 问题：<https://github.com/Avecosystem/VERONICA-CODE/issues>
