<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.da.md">Dansk</a> · <a href="README.ja.md">日本語</a> · <a href="README.pl.md">Polski</a> · <a href="README.ru.md">Русский</a> · <a href="README.bs.md">Bosanski</a> · <a href="README.ar.md">العربية</a> · <a href="README.no.md">Norsk</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.uk.md">Українська</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.vi.md">Tiếng Việt</a>
</p>

> 本文是英文 README 的翻译。英文版才是准确版本。如果命令与说明不一致，请以命令为准。
>
> 其他语言：<a href="README.pt-BR.md">Português (Brasil)</a> ·
> <a href="README.bn.md">বাংলা</a>

<h1 align="center">Veronica Code</h1>

<p align="center">
  <b>终端 AI 编码智能体 · Planner → Coder → Reviewer → Executor</b><br />
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

Veronica Code 在你的终端里运行一条严格的四智能体流水线。Planner 把你的请求
变成项目内的 Markdown 计划文件（`.veronica/plans/`），Coder 读取该文件并完成
其中的每一项任务，Reviewer 对照文件检查结果，Executor 运行计划中的验证命令
并修复失败。每次写文件、执行命令和 MCP 调用都要等你按 `y`。任何 API 都能
用——OpenAI、Anthropic、Gemini 或自有端点；密钥只留在这台机器上。

## 安装

需要 **Node.js 18 或更新**（建议 20+）和 `git`。npm 包**尚未发布**，因此请从
仓库安装——一个安装脚本，所有平台命令相同。

**macOS（Apple Silicon 与 Intel）：**

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
veronica --install-launcher   # 可选：在聚焦搜索里搜 "veronica"
```

**CLI / 终端（任何 Unix）：**

```bash
curl -L -o veronica-code.zip https://github.com/Avecosystem/VERONICA-CODE/archive/refs/heads/main.zip
unzip veronica-code.zip
cd VERONICA-CODE-main
sh install.sh
veronica
```

**Windows（PowerShell 或 Git Bash）：**

```powershell
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
sh install.sh
veronica
```

**Linux：**

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
```

## 首次运行

```bash
cd 你的项目
veronica
```

1. 输入 `/api` 并粘贴你的 API 密钥——输入时被遮掩，只存在本地，绝不打印。
   任何 OpenAI / Anthropic / Gemini 格式的 API 都可用；`/api <url>` 指向自有
   端点。
2. 模型会从该 API 自动获取。用 `/model` 选一个。
3. 输入任务——例如 `build a landing page for a coffee shop`——并回答 Planner
   的那一个问题。
4. `shift+tab` 切换模式：**Build**（完整流水线）→ **Asking**（只回答）→
   **Talking**（与 Planner 对话，不写文件）。

输入框上方一行始终显示真实的模式、API、模型和文件夹：

```text
Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash
```

## 斜杠命令

输入 `/` 或按 `ctrl+p` 可查看带说明的完整列表。

**会话：**`/help` — 全部命令列表 · `/docs` — 从代码更新 README ·
`/skills` — 命令面板 · `/status` — 提供商、模型、文件夹 · `/doctor` —
诊断配置与连接 · `/context` — 会话上下文用量 · `/history` — 最近的提问 ·
`/session [new | next | prev | <n> | rename <title> | close [n]]` — 会话标签页（每个标签页保留自己的对话） ·
`/clear` — 清空对话 · `/quit` — 退出 · `/version` — 版本与运行时 ·
`/update` — 检查新版本并显示安装方法 ·
`/skill new <name> | install <path|url> | list | remove <name>` — 自定义技能

**API 与模型：**`/providers` — 受支持的提供商 · `/provider <id|url>` —
切换提供商/端点 · `/endpoint [url]` — 端点 · `/models` — 从模型目录选择 ·
`/use <number|id>` — 目录中的模型 · `/model [id]` — 更换模型 · `/key` — API
密钥（仅本地，绝不打印） · `/setup` — 设置向导 · `/api [provider|url]` — 设置
密钥，模型会自动选好 · `/save` — 保存设置 · `/allowhost <host>` — 信任某主机

**工作区与文件：**`/workspace [path]` — 查看/切换文件夹 · `/files [dir]` —
列出文件 · `/read <path>` — 查看文件 · `/diff` — 未提交的更改 · `/git <args>` —
只读 git · `/run [command]` — 本地运行项目 · `/stop` — 停止预览 · `/test` —
测试命令（需批准） · `/translate-readme [language]` — 翻译工作区 README

**智能体：**`/plan <task>` — 只运行 Planner · `/ask <question>` — 提问 ·
`/review [task]` — Reviewer · `/explain <path>` — 解释文件 · `/languages` —
支持的语言 · `/lang <id|auto>` — 选择语言 ·
`/mcp [list | add <name> <command> | remove <name> | tools <name>]` — MCP 服务器

**构建技能：**`/web <idea>` · `/site <idea>`（同 /web） · `/app <idea>` ·
`/uiux <focus>` · `/integrate <api>` · `/fix <bug>` · `/init`（AGENTS.md） ·
`/browser-automation <task>` · `/persistent-memory <task>` · `/scientific-research <task>` ·
`/diagram-design <task>` · `/cybersecurity-analysis <task>` · `/harness-engineering <task>` ·
`/context-database <task>`

## 安全

- **审批关卡** —— 每次写文件、命令和 MCP 调用都等你按 `y`。
- **工作区边界** —— 路径不得越出启动文件夹；`.env`、`*.pem`、`*.key`、
  `.ssh/` 一律拒绝。
- **安全命令** —— 不使用 shell，只走白名单，并过滤掉密钥的环境变量。
- **本地密钥** —— 仅所有者可读写（0600），绝不打印或记录。

完整模型见 [SECURITY.md](SECURITY.md) · 备注：
[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md)

## 许可证

MIT — by Av Ecosystem · BABE AI.