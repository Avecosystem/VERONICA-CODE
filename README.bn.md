<p align="center">
  <b>বাংলা</b> · <a href="README.md">English</a>
</p>

> This is a translation of the English README. The English version is the
> source of truth. If a command and a paragraph disagree, run the command.
>
> Also available in: <a href="README.zh-CN.md">简体中文</a> · <a href="README.pt-BR.md">Português (Brasil)</a>

<hr>
<h1 align="center">Veronica Code</h1>

<p align="center">
  <b>টার্মিনাল AI কোডিং এজেন্ট · Planner → Coder → Reviewer → Executor</b><br />
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

<hr>

Veronica Code একটি টার্মিনাল কোডিং এজেন্ট, যার কঠোর লিনিয়ার পাইপলাইন এবং প্রতিটি পরিবর্তনের আগে মানব অনুমোদনের একটি গেট রয়েছে।

- **Planner → Coder → Reviewer → Executor.** একটি প্রশ্নের উত্তর Planner দেয় এবং সেখানেই থেমে যায়। একটি বিল্ড অনুরোধ একটি দ্রুত প্রশ্ন করে, তারপর Planner `.veronica/plans/` ফোল্ডারে একটি Markdown পরিকল্পনা ফাইল লেখে।
- **পরিকল্পনা ফাইলই কাজ চালায়।** Coder-কে তার প্রথম লেখার আগে পরিকল্পনা ফাইলটি পড়তে হবে এবং সেখানে থাকা প্রতিটি কাজ সম্পাদন করতে হবে; Reviewer ফাইলের সাপেক্ষে ফলাফল যাচাই করে; Executor তার যাচাইকরণ কমান্ড চালায় এবং ব্যর্থতা ঠিক করে। অ্যাপটি ধাপগুলো শেষ হওয়ার সঙ্গে সঙ্গে ফাইলের চেকবক্স ও অগ্রগতি হালনাগাদ করে।
- **আপনার `y` ছাড়া কিছুই পরিবর্তন হয় না।** প্রতিটি কোড লেখা, কমান্ড এবং MCP কলের আগে একটি অনুমোদন ডায়ালগ খোলে। পরিকল্পনা ফাইলটি অ্যাপ-তৈরি একটি আর্টিফ্যাক্ট, তাই এটি ডায়ালগ ছাড়াই লেখা হয়।
- **একটি ওয়ার্কস্পেস, যেকোনো API।** এজেন্টরা শুধু লঞ্চ ফোল্ডারেই কাজ করতে পারে। যেকোনো OpenAI-সামঞ্জস্যপূর্ণ, Anthropic বা Gemini API কাজ করে; কী লোকালেই থাকে।

## ইনস্টল

**Node.js 18 বা তার নতুন সংস্করণ** (20+ প্রস্তাবিত) এবং `git` প্রয়োজন। `node --version` দিয়ে যাচাই করুন। npm প্যাকেজটি এখনও প্রকাশিত হয়নি, তাই সোর্স থেকে ইনস্টল করুন; নিচের কমান্ডগুলো অ্যাপটি বিল্ড করে এবং একমাত্র `veronica` কমান্ডটি আপনার `PATH`-এ লিংক করে।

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

Apple Silicon ও Intel—দুই ক্ষেত্রেই সোর্স ইনস্টল একই রকম—কোনো কিছুই প্রি-বিল্ট ডাউনলোড করা হয় না।

### Windows (PowerShell)

```powershell
git clone https://github.com/Avecosystem/VERONICA-CODE.git "$HOME\veronica-code"
Set-Location "$HOME\veronica-code"
npm install
npm run setup
```

Git Bash, MSYS বা WSL-এ আপনি বদলে `./install.sh` চালাতে পারেন।

### Linux (x64 বা arm64)

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git ~/veronica-code
cd ~/veronica-code
./install.sh
```

`./install.sh` `npm install` চালায়, প্রজেক্টটি বিল্ড করে এবং `npm link` চালায়। `npm run setup` বিল্ড ও লিংকের ধাপগুলো সম্পাদন করে—আগে `npm install` চালান। `veronica --version` এবং `veronica --help` দিয়ে ইনস্টল যাচাই করুন।

## প্রথম রান

```bash
cd ~/my-project
veronica
```

1. যেকোনো প্রোভাইডার বা এন্ডপয়েন্ট দিয়ে `/api` দিয়ে একটি কী যোগ করুন বা `/setup` চালান।
2. একটি কাজ টাইপ করুন, উদাহরণস্বরূপ `build a landing page for a coffee shop`।
3. Planner-এর একটি প্রশ্নের উত্তর দিন। পরিকল্পনাটি `.veronica/plans/`-এ সংরক্ষিত হয়; Coder একে একে ফাইল প্রস্তাব করে — `y` বা `n` চাপুন।
4. Reviewer পরিকল্পনাটি পরীক্ষা করে এবং Executor যাচাইকরণ কমান্ডটি চালায়।

প্রম্পটের উপরের সর্বশেষ লাইনটি সবসময় প্রকৃত মোড, API, মডেল ও ফোল্ডার দেখায়, উদাহরণস্বরূপ:

```text
Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash
```

পরিবেশের ওভাররাইডস: `VERONICA_API_KEY`, `VERONICA_BASE_URL`,
`VERONICA_MODEL`, `VERONICA_PROVIDER`, `VERONICA_API_STYLE`,
`VERONICA_AUTH_STYLE`, `VERONICA_ALLOW_HOST`.

## পরিকল্পনার ফাইল

প্রতিটি বিল্ড অনুরোধ ওয়ার্কস্পেসের ভেতরে একটি সাধারণ Markdown পরিকল্পনা তৈরি করে:

```text
.veronica/plans/<UTC-timestamp>-<slug>.md
```

ফাইলটিতে লক্ষ্য, একটি কাজের চেকলিস্ট (ফাইল, কাজ, বিবরণ), যাচাইকরণ কমান্ড, একটি ধাপের অগ্রগতির তালিকা এবং ঐচ্ছিক নোট থাকে। Coder-কে তার প্রথম লেখার আগে সেটি `read_file` করতে হবে, এবং Reviewer ও Executor-ও এর পথ পান। এটি মানুষ ও এজেন্টদের স্বাধীনভাবে পড়ার জন্য লেখা — এর কোনো নির্দিষ্ট টেমপ্লেট নেই এবং অ্যাপ কখনো এটিকে আবার পার্স করে না।

## কী ও মোড

| কী | কাজ |
| --- | --- |
| `Enter` | প্রম্পট পাঠান |
| `Shift+Tab` | মোড বদলান: **Build** (সম্পূর্ণ পাইপলাইন) → **Asking** (শুধু উত্তর) → **Talking** (Planner চ্যাট, কোনো লেখা নয়) |
| `Ctrl+P` বা `/` | কমান্ড প্যালেট খুলুন |
| `y` / `n` | অপেক্ষমাণ ফাইল লেখা, কমান্ড বা MCP কল অনুমোদন বা প্রত্যাখ্যান করুন |
| `Esc` | প্যালেট/পিকার বন্ধ করুন বা কোনো অনুমোদন প্রত্যাখ্যান করুন |
| `Ctrl+G` | সাইডবারে ফোকাস করুন |
| `Ctrl+C` | চলমান পাইপলাইন বাতিল করুন; নিষ্ক্রিয় অবস্থায় বন্ধ করতে আবার চাপুন |
| `↑` / `↓`, মাউস হুইল, `PageUp` / `PageDown` | ট্রান্সক্রিপ্ট স্ক্রল করুন |

## স্ল্যাশ কমান্ড

বর্ণনাসহ কমান্ডগুলো দেখতে `/` টাইপ করুন বা `Ctrl+P` চাপুন।

| গ্রুপ | কমান্ড | কী করে |
| --- | --- | --- |
| **সেশন** | `/help` | সব কমান্ডের তালিকা দেখায় |
| | `/skills` | কমান্ড প্যালেট খোলে |
| | `/status` | প্রোভাইডার, মডেল, এন্ডপয়েন্ট ও ফোল্ডার দেখায় |
| | `/doctor` | কনফিগারেশন ও সংযোগ নির্ণয় করে |
| | `/context` | সেশন কনটেক্সটের ব্যবহারের আনুমানিক হিসাব দেখায় |
| | `/history` | সাম্প্রতিক প্রম্পট দেখায় |
| | `/clear` | ট্রান্সক্রিপ্ট মুছে ফেলে |
| | `/quit` | Veronica Code থেকে বেরিয়ে যায় |
| | `/version` | সংস্করণ ও রানটাইম দেখায় |
| | `/setup` | সেটআপ উইজার্ড খোলে |
| **প্রোভাইডার** | `/providers` | সমর্থিত প্রোভাইডার প্রিসেটের তালিকা দেখায় |
| | `/provider <id\|url> [style] [auth]` | প্রোভাইডার, এন্ডপয়েন্ট বা ওয়্যার ফরম্যাট পরিবর্তন করে |
| | `/endpoint [url]` | API এন্ডপয়েন্ট দেখায় বা সেট করে |
| | `/models` | মডেল ক্যাটালগ খুঁজে একটি বেছে নেয় |
| | `/use <number\|id>` | ক্যাটালগের একটি মডেলে পরিবর্তন করে |
| | `/model [id]` | মডেল পরিবর্তন করে |
| | `/key` | API কী সেট করে (স্থানীয়ভাবে সংরক্ষিত হয়, কখনও প্রদর্শিত হয় না) |
| | `/api [provider\|url]` | কী সেট করে; আপনার জন্য একটি মডেল বেছে নেওয়া হয় |
| | `/save` | প্রোভাইডার, এন্ডপয়েন্ট ও মডেল স্থানীয়ভাবে সংরক্ষণ করে |
| | `/allowhost <host>` | কী পাওয়ার জন্য একটি হোস্টকে বিশ্বস্ত করে |
| **ওয়ার্কস্পেস** | `/workspace [path]` | কার্যকর ফোল্ডার দেখায় বা পরিবর্তন করে |
| | `/files [dir]` | ওয়ার্কস্পেসের ফাইলগুলোর তালিকা দেখায় |
| | `/read <path>` | ওয়ার্কস্পেসের একটি ফাইল দেখায় |
| | `/diff` | অকমিট করা পরিবর্তন দেখায় (শুধু পড়ার জন্য git) |
| | `/git <args>` | একটি শুধু-পড়ার git কমান্ড চালায় |
| | `/run [command]` | প্রকল্পটি স্থানীয়ভাবে চালিয়ে তার ঠিকানা প্রদর্শন করে |
| | `/stop` | স্থানীয় প্রিভিউ বন্ধ করে |
| | `/test` | অনুমোদনের পর প্রকল্পের টেস্ট কমান্ড চালায় |
| **এজেন্ট** | `/plan <task>` | শুধু Planner চালায় — কোনো কোড লেখা হয় না |
| | `/ask <question>` | মডেলকে একটি প্রশ্ন করে — কোনো টুল নয় |
| | `/review [task]` | ওয়ার্কস্পেসের উপর Reviewer চালায় |
| | `/explain <path>` | একটি ফাইল ব্যাখ্যা করে |
| | `/languages` | এজেন্টরা যেসব ভাষায় লিখতে পারে তার তালিকা দেখায় |
| | `/lang <id\|auto>` | পরবর্তী কাজের জন্য ভাষা নির্ধারণ করে |
| | `/translate-readme [language]` | ওয়ার্কস্পেসের README অনুবাদ করে |
| | `/skill new\|install\|list\|remove` | আপনার নিজের স্কিল পরিচালনা করে |
| | `/mcp [list\|add\|remove\|tools]` | MCP সার্ভার পরিচালনা করে |
| **স্কিল তৈরি** | `/web <what the site is>` | একটি রেসপন্সিভ HTML/CSS/JS ওয়েবসাইট তৈরি করে |
| | `/site <what the site is>` | `/web`-এর উপনাম |
| | `/app <what the app does>` | একটি কার্যকর ওয়েব অ্যাপ তৈরি করে |
| | `/uiux <what to improve>` | UI/UX পর্যালোচনা করে উন্নত করে |
| | `/integrate <api and goal>` | একটি বাহ্যিক API নিরাপদভাবে সংযুক্ত করে |
| | `/fix <what is broken>` | একটি বাগ পুনরাবৃত্তি করে ও সংশোধন করে |
| | `/init` | প্রকল্পটি বিশ্লেষণ করে `AGENTS.md` লেখে |

## CLI অপশন

| অপশন | কী করে |
| --- | --- |
| `veronica [options]` | বর্তমান ফোল্ডারে TUI শুরু করে |
| `--workspace <dir>` | এজেন্টরা যে ফোল্ডারে কাজ করতে পারে (ডিফল্ট: বর্তমান ফোল্ডার) |
| `--provider <id>` / `--base-url <url>` / `--model <id>` | প্রোভাইডার, এন্ডপয়েন্ট ও মডেল নির্বাচন করে |
| `--api-style openai\|anthropic\|gemini` / `--auth-style bearer\|x-api-key\|api-key\|query` | ওয়্যার ফরম্যাট ও ক্রেডেনশিয়াল স্টাইল নির্ধারণ করে |
| `--allow-host <host>` / `--save` | কোনো হোস্টকে বিশ্বাস করে / উপরের অপশনগুলো সংরক্ষণ করে |
| `--configure` / `--check` | UI ছাড়াই সেটিংস সংরক্ষণ করে / কনফিগ ও সংযোগ যাচাই করে |
| `--list-providers` / `--list-models` | প্রোভাইডার প্রিসেট / মডেল ক্যাটালগ প্রিন্ট করে |
| `--install-launcher` / `--remove-launcher` | macOS Spotlight লঞ্চার যোগ বা সরায় |
| `--version` / `--help` | ভার্সন / সম্পূর্ণ হেল্প প্রিন্ট করে |

সম্পূর্ণ অপশন তালিকার জন্য `veronica --help` চালান।

## নিরাপত্তা

- **অনুমোদনের ফটক:** ফাইল লেখা, শেল কমান্ড এবং MCP কল `y`-এর জন্য অপেক্ষা করে।
  কোনো ফাইল বা কমান্ড একবার প্রত্যাখ্যান করলে সেই রানে আর জিজ্ঞাসা করা হয় না।
- **ওয়ার্কস্পেস সীমানা:** পাথগুলো লঞ্চ ফোল্ডারের ভেতরেই রিজলভ হয়; `..`,
  সীমানা ছাড়ানো সিমলিংক এবং সংবেদনশীল ফাইল (`.env`, `*.pem`, `*.key`, `.ssh/…`)
  প্রত্যাখ্যান করা হয়।
- **নিরাপদ কমান্ড:** কমান্ডগুলো শেল ছাড়াই একটি অনুমোদিত তালিকার বিপরীতে চলে;
  চাইল্ড প্রসেসগুলো আপনার API key ছাড়া ফিল্টার করা এনভায়রনমেন্ট পায়।
- **রৈখিক পাইপলাইন:** ধাপগুলো কখনো পিছনে ফিরে যায় না। কোড লিখতে পারে শুধু Coder — এবং
  মেরামতের পাস চলাকালে Executor — এবং তা সবসময় প্রম্পটের মাধ্যমে হয়।
- **লোকাল key:** শুধুমাত্র মালিকের পারমিশনে সংরক্ষিত থাকে এবং কখনো প্রিন্ট বা লগ করা হয় না।

সম্পূর্ণ মডেলের জন্য [SECURITY.md](SECURITY.md) দেখুন।

## উন্নয়ন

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

`scripts/verify.py` বিল্ট করা অ্যাপের বিপরীতে README কমান্ডের কভারেজ, অনুবাদের উপস্থিতি,
নিরাপত্তার অপরিবর্তনীয়তা এবং প্ল্যান-ফাইলের প্রবাহ যাচাই করে। আরও নোট রয়েছে
[docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md)-এ।

## লাইসেন্স

MIT — by Av Ecosystem · BABE AI.
