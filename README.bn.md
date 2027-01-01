<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.da.md">Dansk</a> · <a href="README.ja.md">日本語</a> · <a href="README.pl.md">Polski</a> · <a href="README.ru.md">Русский</a> · <a href="README.bs.md">Bosanski</a> · <a href="README.ar.md">العربية</a> · <a href="README.no.md">Norsk</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.uk.md">Українська</a> · <b>বাংলা</b> · <a href="README.el.md">Ελληνικά</a> · <a href="README.vi.md">Tiếng Việt</a>
</p>

> এটি ইংরেজি README-এর অনুবাদ। ইংরেজি ভার্সনটাই মূল। কমান্ড ও বর্ণনার মেলে না
> দেখলে কমান্ডটাই চালিয়ে দেখুন।
>
> অন্যান্য ভাষা: <a href="README.zh-CN.md">简体中文</a> ·
> <a href="README.pt-BR.md">Português (Brasil)</a>

<h1 align="center">Veronica Code</h1>

<p align="center">
  <b>টার্মিনাল AI কোডিং এজেন্ট · Planner → Coder → Reviewer → Executor</b><br />
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

Veronica Code আপনার টার্মিনালেই কঠোর চার-ধাঁচের পাইপলাইন চালায়। Planner আপনার
অনুরোধটি প্রজেক্টের ভেতরে `.veronica/plans/` ফোল্ডারে একটি Markdown পরিকল্পনা
ফাইলে রূপ দেয়, Coder সেই ফাইল পড়ে প্রতিটি কাজ করে, Reviewer ফাইলের সাপেক্ষে
ফলাফল যাচাই করে, এবং Executor পরিকল্পনার যাচাইকরণ কমান্ড চালিয়ে সমস্যা ঠিক করে।
প্রতিটি ফাইল লেখা, কমান্ড ও MCP কলের আগে আপনার `y` দরকার। যেকোনো API চলে —
OpenAI, Anthropic, Gemini বা নিজের এন্ডপয়েন্ট; কী এই মেশিনেই থাকে।

## ইনস্টল

Node.js 18 বা নতুন (20+ ভালো) ও `git` দরকার। npm প্যাকেজ এখনো **প্রকাশিত হয়নি**,
তাই রিপোজিটরি থেকে ইনস্টল করুন — একই ইনস্টলার, সব প্ল্যাটফর্মে একই কমান্ড।

**macOS (Apple Silicon ও Intel):**

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
veronica --install-launcher   # ঐচ্ছিক: Spotlight-এ "veronica" সার্চ করুন
```

**CLI / terminal (যেকোনো Unix):**

```bash
curl -L -o veronica-code.zip https://github.com/Avecosystem/VERONICA-CODE/archive/refs/heads/main.zip
unzip veronica-code.zip
cd VERONICA-CODE-main
sh install.sh
veronica
```

**Windows (PowerShell বা Git Bash):**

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

## ডেস্কটপ অ্যাপ (Windows / macOS / Linux)

**লেটেস্ট রিলিজ** থেকে রেডি-টু-রান ডেস্কটপ অ্যাপ ডাউনলোড করুন — বিল্ডের কোনো প্রয়োজন নেই। অ্যাপটি একই CLI টার্মিনালকে xterm.js ফ্রন্টএন্ড, নেটিভ মেনু, উইন্ডো কন্ট্রোল এবং নিরাপদ IPC দিয়ে মোড়ে দেয়।

| প্ল্যাটফর্ম | ডাউনলোড | নোট |
| --- | --- | --- |
| **macOS (Apple Silicon)** | `Veronica Code-<version>-arm64.dmg` | Applications-এ টেনে আনুন; GitHub Releases-এর মাধ্যমে অটো-আপডেট |
| **macOS (Intel)** | `Veronica Code-<version>-x64.dmg` | Applications-এ টেনে আনুন |
| **Windows (x64)** | `Veronica Code Setup <version>.exe` (NSIS) | Start Menu + Desktop শর্টকাট তৈরি করে; পোর্টেবল `.exe`-ও আছে |
| **Windows (ARM64)** | `Veronica Code Setup <version>-arm64.exe` | নেটিভ ARM64 বিল্ড |
| **Linux (x64)** | `Veronica Code-<version>.AppImage` | `chmod +x` দিয়া চালান; apt-ভিত্তিক ডিস্ট্রোর জন্য `.deb`-ও আছে |
| **Linux (ARM64)** | `Veronica Code-<version>-arm64.AppImage` | Raspberry Pi, ARM ল্যাপটপের জন্য |

**প্রথমবার চালানো** (CLI-এর মতোই):
1. অ্যাপ খুলুন — একটি টার্মিনাল উইন্ডো খুলবে
2. `/api` লিখে আপনার API কী পেস্ট করুন (মাস্কড ইনপুট, লোকালে `0600`-এ জমা থাকে)
3. `/model` দিয়ে মডেল বেছে নিন
4. কোডিং শুরু করুন — `shift+tab` দিয়ে Build → Asking → Talking মোড সাইকেল করুন

ডেস্কটপ অ্যাপ CLI-এর সাথে একই কনফিগ ফোল্ডার শেয়ার করে (`~/.config/veronica-code` / `%APPDATA%\veronica-code`), তাই কী ও সেটিংস অটোমেটিক্যালি সিঙ্ক হবে।

## প্রথমবার চালানো

```bash
cd your-project
veronica
```

1. `/api` লিখে আপনার API কী পেস্ট করুন — টাইপ করার সময় মাস্ক করা, লোকালে
   জমা, কখনো প্রিন্ট হয় না। যেকোনো OpenAI/Anthropic/Gemini-ধাঁচের API কাজ করে;
   `/api <url>` दिए নিজের এন্ডপয়েন্ট বেছে নিন।
2. ওই API থেকে মডেলগুলো নিজে নিজে fetched হয়। `/model` দিয়ে একটা বেছে নিন।
3. কাজ লিখুন — যেমন `build a landing page for a coffee shop` — এবং Planner-এর
   একটিমাত্র প্রশ্নের উত্তর দিন।
4. `shift+tab` মোড বদলায়: **Build** (পুরো পাইপলাইন) → **Asking** (শুধু উত্তর) →
   **Talking** (Planner চ্যাট, কোনো লেখা নেই)।

প্রম্পটের উপরের লাইনেই সত্যিকারের মোড, API, মডেল ও ফোল্ডার দেখায়:

```text
Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash
```

## স্ল্যাশ কমান্ড

`/` টাইপ করলে বা `ctrl+p` চাপলে পুরো তালিকা বর্ণনা সহ দেখা যায়।

**সেশন:** `/help` — সব কমান্ডের তালিকা · `/docs` — README কোড থেকে হালনাগাদ ·
`/skills` — কমান্ড প্যালেট · `/status` — প্রোভাইডার, মডেল, ফোল্ডার ·
`/doctor` — কনফিগ ও সংযোগ নির্ণয় · `/context` — সেশনের context ব্যবহার ·
`/history` — সাম্প্রতিক প্রম্পট · `/clear` — ট্রান্সক্রিপ্ট মুছুন ·
`/session [new | next | prev | <n> | rename <title> | close [n]]` — সেশন ট্যাব (প্রতিটি ট্যাবে আলাদা কথোপকথন) ·
`/quit` — প্রস্থান · `/version` — ভার্সন ও রানটাইম ·
`/update` — নতুন রিলিজের খোঁজ ও ইনস্টল নির্দেশ ·
`/skill new <name> | install <path|url> | list | remove <name>` — নিজের স্কিল

**API ও মডেল:** `/providers` — সমর্থিত প্রোভাইডার তালিকা ·
`/provider <id|url>` — প্রোভাইডার/এন্ডপয়েন্ট বদল · `/endpoint [url]` — এন্ডপয়েন্ট ·
`/models` — মডেল ক্যাটালগ থেকে বেছে নিন · `/use <number|id>` — ক্যাটালগ মডেল ·
`/model [id]` — মডেল বদল · `/key` — API কী (локাল, প্রিন্ট হয় না) ·
`/setup` — সেটআপ উইজার্ড · `/api [provider|url]` — কী বসান, মডেল নিজে বেছে যাবে ·
`/save` — সেটিংস সেভ · `/allowhost <host>` — হোস্টকে অনুমতি

**ওয়ার্কস্পেস ও ফাইল:** `/workspace [path]` — ফোল্ডার দেখুন/বদল ·
`/files [dir]` — ফাইল তালিকা · `/read <path>` — ফাইল দেখুন ·
`/diff` — uncommitted পরিবর্তন · `/git <args>` — read-only git ·
`/run [command]` — প্রজেক্ট লোকালি চালান · `/stop` — প্রিভিউ বন্ধ ·
`/test` — টেস্ট কমান্ড (অনুমোদনের পরে) · `/translate-readme [language]` — README অনুবাদ

**এজেন্ট:** `/plan <task>` — শুধু Planner · `/ask <question>` — প্রশ্ন করুন ·
`/review [task]` — Reviewer · `/explain <path>` — ফাইল বুঝুন · `/languages` —
ভাষার তালিকা · `/lang <id|auto>` — ভাষা বাছাই ·
`/mcp [list | add <name> <command> | remove <name> | tools <name>]` — MCP সার্ভার

**বিল্ড স্কিল:** `/web <idea>` · `/site <idea>` (একই) · `/app <idea>` ·
`/uiux <focus>` · `/integrate <api>` · `/fix <bug>` · `/init` (AGENTS.md) ·
`/browser-automation <task>` · `/persistent-memory <task>` · `/scientific-research <task>` ·
`/diagram-design <task>` · `/cybersecurity-analysis <task>` · `/harness-engineering <task>` ·
`/context-database <task>`

## নিরাপত্তা

- **অনুমোদনের গেট** — প্রতিটি লেখা, কমান্ড ও MCP কলের আগে `y`।
- **ওয়ার্কস্পেস সীমা** — পাথ লঞ্চ ফোল্ডারের ভেতরেই; `.env`, `*.pem`, `*.key`,
  `.ssh/` প্রত্যাখ্যাত।
- **নিরাপদ কমান্ড** — শেল নেই, অনুমতিতালিকা বাদে কিছুই না; কী ছাড়া ফিল্টার করা
  এনভায়রনমেন্ট।
- **লোকাল কী** — শুধু মালিকের অনুমতি (0600), প্রিন্ট বা লগ হয় না।

পূর্ণ নিয়ম: [SECURITY.md](SECURITY.md) · নোটস:
[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md)

## ডেভেলপমেন্ট

```bash
npm install
npm run build          # CLI কে dist/ এ কম্পাইল
npm test               # ইউনিট টেস্ট
npm run verify         # বিল্ড + ডকস, সেফটি ও প্ল্যান-ফাইল গেট
npm run docs:sync      # এই README কোড থেকে পুনর্গঠন
npm run docs:check     # README পুরানো হলে ফেইল
npm run pty:regression # টার্মিনাল রিগ্রেশন (macOS/Linux)
```

### ডেস্কটপ অ্যাপ ডেভেলপমেন্ট

```bash
npm run electron:dev    # ডেভ মোড হট রিলোডের সাথে (CLI + Electron)
npm run electron:pack   # আনপ্যাকড অ্যাপ বিল্ড (dist-electron/)
npm run electron:dist   # সব প্ল্যাটফর্মের জন্য ইনস্টলার বিল্ড (সাইনিংয়ের জন্য CI সিক্রেট লাগবে)
```

Electron সোর্স `electron/` ফোল্ডারে আছে:
- `main.ts` — মেইন প্রসেস, CLI স্পন করে, উইন্ডো ম্যানেজ করে
- `preload.ts` — নিরাপদ IPC ব্রিজ (contextIsolation)
- `renderer/` — xterm.js টার্মিনাল ফ্রন্টএন্ড

## লাইসেন্স

MIT — by Av Ecosystem · BABE AI.
