<p align="center">
  <b>বাংলা</b> · <a href="README.md">English</a>
</p>

> This is a translation of the English README. The English version is the
> source of truth. If a command and a paragraph disagree, run the command.
>
> Also available in: <a href="README.zh-CN.md">简体中文</a> · <a href="README.pt-BR.md">Português (Brasil)</a>

<hr>
<p align="center">
  <h1>Veronica Code</h1>
  <b>টার্মিনাল AI কোডিং এজেন্ট · Planner → Coder → Reviewer → Executor</b>
</p>

<p align="center">
  <a href="#1-veronica-code-কী">ওভারভিউ</a> •
  <a href="#2-চার-এজেন্ট-পাইপলাইন">পাইপলাইন</a> •
  <a href="#3-মানব-অনুমোদন-গেট">নিরাপত্তা</a> •
  <a href="#4-ইনস্টলেশন">ইনস্টল</a> •
  <a href="#5-প্রথম-রান">সেটআপ</a> •
  <a href="#6-veronica-code-ব্যবহার-করা">ব্যবহার</a> •
  <a href="#7-প্রোভাইডার-এবং-মডেল">প্রোভাইডার</a> •
  <a href="#8-কমান্ড-লাইন-বিকল্পসমূহ">অপশন</a> •
  <a href="#9-কনফিগারেশন">কনফিগারেশন</a> •
  <a href="#10-ডেভেলপমেন্ট">ডেভেলপমেন্ট</a> •
  <a href="#11-চিট-শিট">চিট শিট</a>
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

<hr>

## 1. Veronica Code কী?

Veronica Code হলো একটি **শুধুমাত্র-টার্মিনাল** AI কোডিং সহকারী। এটি আপনার শেলে চলে, macOS, Linux এবং Windows-এ, এবং এটি ঠিক একটি কাজই করে: একটি কোডিং টাস্ক নিয়ে তা একটি নির্দিষ্ট চার-এজেন্ট পাইপলাইনের মধ্য দিয়ে এগিয়ে নিয়ে যাওয়া, যেখানে প্রতিটি পরিবর্তনের সামনে একটি মানব অনুমোদন গেট থাকে।

- **কোনো ওয়েবসাইট নেই। কোনো ওয়েব অ্যাপ নেই। কোনো ডেস্কটপ অ্যাপ নেই। কোনো অতিরিক্ত রানটাইম নেই।** একটি Node.js প্রসেস, একটি বাইনারি-সদৃশ এন্ট্রি পয়েন্ট, একটি টার্মিনাল।
- **যেকোনো API।** OpenRouter, OpenAI, Anthropic, Google Gemini — অথবা OpenAI chat-completions ফরম্যাটে কথা বলে এমন যেকোনো এন্ডপয়েন্ট (Ollama, LM Studio, vLLM, Together, Groq, আপনার নিজের গেটওয়ে)।
- **যেকোনো মডেল।** প্রোভাইডারের নিজস্ব মডেল ক্যাটালগ রানটাইমে আনা হয়, তাই আপনি কখনোই একটি মডেলে আটকে থাকবেন না।
- **আপনি ছাড়া কিছুই ঘটে না।** এজেন্টরা অবাধে পড়তে, পরিকল্পনা করতে এবং রিভিউ করতে পারে। একটি ফাইল লেখা বা একটি কমান্ড চালানোর জন্য টার্মিনালে স্পষ্টভাবে `y` দেওয়া প্রয়োজন।

> **আগের রিলিজ।** `v0.1.0` ছিল একই ধারণার একটি Rust ইমপ্লিমেন্টেশন।
> এটি [`rust-v0.1.0`](https://github.com/Avecosystem/VERONICA-CODE/tree/rust-v0.1.0)
> ব্রাঞ্চে এবং [v0.1.0 রিলিজ পেজে](https://github.com/Avecosystem/VERONICA-CODE/releases/tag/v0.1.0) উপলব্ধ রয়েছে।
> বর্তমান `main` ব্রাঞ্চটি হলো Node.js + TypeScript রিরাইট।

## 2. চার-এজেন্ট পাইপলাইন

```
        ┌──────────┐   ┌─────────┐   ┌──────────┐   ┌──────────┐
task →  │ Planner  │ → │  Coder  │ → │ Reviewer │ → │ Executor │
        └──────────┘   └─────────┘   └──────────┘   └──────────┘
            plan       file edits      critique     safe commands
```

পাইপলাইনটি একটি **কঠোর রৈখিক স্টেট মেশিন**। কোনো পশ্চাদমুখী রূপান্তর নেই: Reviewer কাজটি Coder-এর কাছে ফেরত পাঠাতে পারে না, এবং Executor পুনরায় পরিকল্পনা করতে পারে না। কোনো ধাপ ব্যর্থ হলে, রানটি থেমে যায় এবং কেন থেমেছে তা জানায়।

| এজেন্ট | যা করতে পারে | যা **করতে পারে না** |
| --- | --- | --- |
| **Planner** | ডিরেক্টরি তালিকাভুক্ত করা, ফাইল পড়া, একটি ক্রমবদ্ধ পরিকল্পনা তৈরি করা | ফাইল লেখা, কমান্ড চালানো |
| **Coder** | ফাইল পড়া, ফাইল লেখার প্রস্তাব দেওয়া (প্রতিটির জন্য অনুমোদন প্রয়োজন) | কমান্ড চালানো |
| **Reviewer** | ফাইল পড়া, বাগ এবং প্রান্তিক ক্ষেত্রগুলি রিপোর্ট করা | ফাইল লেখা, কমান্ড চালানো |
| **Executor** | ফাইল পড়া, যাচাইকরণ কমান্ডের প্রস্তাব দেওয়া (প্রতিটির জন্য অনুমোদন প্রয়োজন) | ফাইল লেখা |

একটি ধাপের ভিতরে এজেন্ট সীমিত সংখ্যক টার্নের জন্য টুল ব্যবহার করতে পারে, যাতে বিভ্রান্ত মডেল অনন্তকাল লুপ করতে না পারে।

### Planner-ই গেট: শুধুমাত্র প্রকৃত কাজই পাইপলাইনের মধ্য দিয়ে যায়

কিছু ঘটার আগে, Planner আপনার বার্তা পড়ে এবং সিদ্ধান্ত নেয় এটি কী ধরনের অনুরোধ। এটি একই টার্নে উত্তর দেয়, তাই কোনো অতিরিক্ত কল হয় না:

| অভিপ্রায় | আপনি যা পাঠিয়েছেন | যা ঘটে |
| --- | --- | --- |
| `answer` | একটি প্রশ্ন, একটি শুভেচ্ছা, "এটি ব্যাখ্যা করুন" | **Planner উত্তর দেয়** এবং রান শেষ হয় — Coder, Reviewer এবং Executor-কে *skipped* হিসেবে চিহ্নিত করা হয় |
| `clarify` | পরিকল্পনা করার জন্য খুব অস্পষ্ট কিছু ("কিছু একটা বানান") | Planner **একটি** ছোট প্রশ্ন করে এবং থেমে যায় |
| `build` | "একটি ওয়েবসাইট বানান", "এই বাগটি ঠিক করুন", "একটি টেস্ট যোগ করুন" | সম্পূর্ণ পাইপলাইন চলে: পরিকল্পনা → কোড → পর্যালোচনা → যাচাই |

সুতরাং একটি সাধারণ বার্তার জন্য চারটির পরিবর্তে **একটি** মডেল কল খরচ হয়, এবং আপনি যে কাজটি চেয়েছেন তা কখনোই তিনজন এজেন্টের বারবার "অনুগ্রহ করে কাজটি বর্ণনা করুন" বলার সাথে মিশে যায় না।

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

একটি build অনুরোধের জন্য Planner একটি **কাঠামোবদ্ধ পরিকল্পনা**ও হস্তান্তর করে — লক্ষ্য, প্রতি ফাইলের জন্য একটি করে নম্বরযুক্ত ধাপ এবং এটি কাজ করে তা প্রমাণ করে এমন কমান্ড। সেই পরিকল্পনাই Coder বাস্তবায়ন করে এবং Executor যাচাই করে, তাই পরিকল্পনা এবং কোড একে অপরের থেকে বিচ্যুত হতে পারে না।

প্রথম Planner টার্নের ফিউজ বাকি পাইপলাইনের তুলনায় কম (60 সেকেন্ড, একটি রিট্রাই): যে প্রোভাইডার এত দ্রুত একটি বার্তা পড়তে পারে না সে হয় ওভারলোডেড অথবা কাজে লাগার জন্য খুব ধীর, এবং মিনিটের পর মিনিট নীরবতার পরিবর্তে আপনি একটি পাঠযোগ্য ত্রুটি পান। আপনি যদি দ্রুততর মডেল চান তাহলে `/model` ক্যাটালগ খোলে।

## 3. মানব অনুমোদন গেট

অনুমোদন গেটই হলো মূল পণ্য। বাকি সবকিছুই সুবিধা মাত্র।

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

- **ফাইল লেখা** প্রস্তাব করা হয়, প্রিভিউ দেখানো হয় এবং তারপরই লেখা হয় — পরমাণবিকভাবে
  (অস্থায়ী ফাইল + rename), যাতে বাধাপ্রাপ্ত রান অর্ধেক ফাইল রেখে যেতে না পারে।
- **কমান্ড**গুলো আপনাকে জিজ্ঞাসা করার *আগেই* একটি allow-list-এর বিরুদ্ধে যাচাই করা হয়, এবং
  **শেল ছাড়া** চালানো হয়।
- একটি প্রস্তাব প্রত্যাখ্যান করলে পাইপলাইন ভেঙে যায় না: এজেন্টকে জানানো হয় যে এটি প্রত্যাখ্যান করা হয়েছে এবং সে চালিয়ে যায়।

### গভীর প্রতিরক্ষা

| স্তর | এটি যা থামায় |
| --- | --- |
| ওয়ার্কস্পেস সীমাবদ্ধতা | `../` ট্রাভার্সাল, রুটের বাইরের অ্যাবসলিউট পাথ, বেরিয়ে যাওয়া সিমলিংক |
| সংবেদনশীল ফাইল প্রত্যাখ্যান | `.env`, `*.pem`, `*.key`, `.ssh/`, `.aws/`, সার্ভিস-অ্যাকাউন্ট ফাইল — কখনোই পড়া হয় না, লেখা হয় না বা মডেলকে দেখানো হয় না |
| কমান্ড allow-list | `rm`, `curl`, `sudo`, `npm install`, `git push`, শেল মেটাক্যারেক্টার, আর্গুমেন্টে `..` |
| শেল-মুক্ত এক্সিকিউশন | কমান্ডগুলো সরাসরি চালানো হয়, তাই চেইনিং এবং রিডাইরেকশন থাকে না |
| এনভায়রনমেন্ট ফিল্টারিং | চাইল্ড প্রসেসগুলো একটি ছোট allow-list পায়; API কী কখনোই উত্তরাধিকার হিসেবে পাওয়া যায় না |
| এন্ডপয়েন্ট ট্রাস্ট | ক্রেডেনশিয়ালটি শুধুমাত্র একটি বিল্ট-ইন প্রোভাইডার, একটি লুপব্যাক অ্যাড্রেস, বা আপনার স্বীকৃত একটি হোস্টে যায় |
| রিডাইরেক্ট প্রত্যাখ্যান | HTTP ক্লায়েন্ট কখনোই রিডাইরেক্ট অনুসরণ করে না, তাই একটি বিশ্বস্ত হোস্ট কী-টিকে অন্য কোথাও পাঠাতে পারে না |
| ব্যাকঅফসহ রিট্রাই | রেট লিমিট এবং ক্ষণস্থায়ী নেটওয়ার্ক ত্রুটি CLI-কে ক্র্যাশ করে না |

সম্পূর্ণ মডেলের জন্য [SECURITY.md](SECURITY.md) দেখুন।

## 4. ইনস্টলেশন

### npm থেকে (যেকোনো প্ল্যাটফর্ম)

> **npm প্যাকেজ এখনও প্রকাশিত হয়নি।** `npm install -g veronica-code` আজ চলবে না — রেজিস্ট্রিতে এমন প্যাকেজ নেই। একবার npm টোকেন কনফিগার হলেই রিলিজ জব সেটি প্রকাশ করবে। তার আগে নিচের দুইটার যেকোনো একটা ব্যবহার করুন:

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh          # গ্লোবাল কমান্ড ইনস্টল করে (macOS / Linux / Windows)
./install.sh --check  # শুধু যাচাই করে, ইনস্টল করে না
```

ইনস্টলার একটিমাত্র কমান্ড ইনস্টল করে — `veronica` — আর `bash` ও `fish`-এর কমপ্লিশনও বসিয়ে দেয়।

### সোর্স থেকে

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
npm install
npm run setup       # builds and links `veronica` globally
```

`npm run setup` চালায় `npm run build` এবং `npm link`। এরপর `veronica` আপনার `PATH`-এর
যেকোনো জায়গা থেকে কাজ করবে।

### প্রয়োজনীয়তা

- **Node.js 18 বা তার নতুন সংস্করণ** (20+ সুপারিশ করা হয়)। `node --version` দিয়ে যাচাই করুন।
- আর কিছুই না। কোনো Python নেই, কোনো Docker নেই, কোনো virtualenv নেই।

### প্ল্যাটফর্ম নোট

| প্ল্যাটফর্ম | নোট |
| --- | --- |
| **macOS** | আপনি যদি লঞ্চারটি ম্যানুয়ালি কপি করে থাকেন তবে `chmod +x` করুন। সাইন না করা ডাউনলোডের জন্য `xattr -d com.apple.quarantine /usr/local/bin/veronica` প্রয়োজন হতে পারে। |
| **Linux** | লঞ্চারটি একটি `#!/usr/bin/env node` স্ক্রিপ্ট; এক্সিকিউটেবল বিটটি ধরে রাখুন। |
| **Windows** | `npm install -g` CMD, PowerShell এবং Git Bash-এ কাজ করে। লঞ্চারটি হলো `veronica.cmd`। |

### Spotlight থেকে চালানো (macOS)

macOS-এ আপনি একটি ছোট `.app` বান্ডেল ইনস্টল করতে পারেন, যেটা Terminal-এ টুলটি খুলে দেয়:

```bash
veronica --install-launcher     # ~/Applications/Veronica Code.app লেখে
veronica --remove-launcher      # আবার সরিয়ে দেয়
```

এরপর **Spotlight-এ "veronica" লিখলেই পাওয়া যাবে** (<kbd>⌘</kbd><kbd>Space</kbd> চাপুন, `veronica` টাইপ করুন, <kbd>Enter</kbd>) — আর স্বাগত বক্সটি চলে আসবে। বান্ডেলের ভেতরে কোনো কী বা কনফিগারেশন থাকে না; এটি শুধু আপনার ইনস্টল করা `veronica`-কে ডাকে, তাই সরিয়ে দিলে আর কিছু বদলায় না।

লঞ্চারটি **ঐচ্ছিক**। `--install-launcher` চালানোর আগে আপনার মেশিনে কিছুই লেখা হয় না, আর এই ফ্ল্যাগ শুধু macOS-এ কাজ করে — Linux আর Windows-এ এটি একটি ছোট বার্তা দেখিয়ে কিছু না করেই বেরিয়ে যায়।

## 5. প্রথম রান

### আমি কোথায় কাজ করব?

আপনি যদি `--workspace` ছাড়া `veronica` শুরু করেন, তাহলে প্রথম স্ক্রিনে জিজ্ঞাসা করা হবে এজেন্টরা কোন ফোল্ডারটি স্পর্শ করতে পারবে:

```
Where should I work?
Every file the agents create stays inside this folder.

❯ 1. Use this folder
     /Users/you/project
     the agent creates new files and folders here

  2. I will give you the path
     type or paste a folder, then press enter
```

আপনি যে ফোল্ডার থেকে চালু করেছেন সেখানে কাজ করতে **1** বেছে নিন। একটি পাথ টাইপ করতে **2** বেছে নিন (একবার নিশ্চিত করার পর একটি অনুপস্থিত ফোল্ডার তৈরি করা হয়)। নির্বাচিত ফোল্ডারটি উপরের বার, ফুটার **এবং প্রম্পট কার্ডে** দেখানো হয়, তাই ইনপুট বক্সটি সবসময় বলে দেয় পরবর্তী টাস্ক কোন ফোল্ডারটি স্পর্শ করবে। পরে `/workspace` দিয়ে পরিবর্তন করুন, অথবা প্রশ্নটি সম্পূর্ণ এড়াতে `--workspace <dir>` পাস করুন।

**আপনার পিঠের পেছনে কিছু তৈরি হয় না।** ভেরোনিকা কোড কখনো আপনার হয়ে ফোল্ডার বেছে নেয় না, নিজে থেকে কোথাও লিখেও ফেলে না। প্রতিটি নতুন ফাইল অনুমতির উইন্ডোর জন্য অপেক্ষা করে — সেই সাথে যে **নতুন ফোল্ডার** তৈরি হবে সেটাও: উইন্ডোতে সেই ফোল্ডারের নাম লেখা থাকে, তাই "হ্যাঁ" বলার আগে পুরো পরিবর্তনটাই দেখা যায়। অ্যাপের নিজস্ব কোনো পছন্দের জায়গা নেই, আর নিজে থেকে `~/Desktop` ছুঁয়ে যায় না; কাজটা আপনার ডিভাইসের ভেতরে যেখানে খুশি রাখুন।

টুলটি শুরু করুন এবং **স্বাগত বক্স** আসবে — অন্য কোডিং CLI-গুলোর মতো একটি গোলাকার ফ্রেম। তার ভেতরে মাসকট দাঁড়িয়ে থাকে পাশে, মাঝখানে স্ল্যাশ চিহ্ন, তার নিচে বড় করে `VERONICA CODE` ওয়ার্ডমার্ক, আর বক্সের নিচের দিকে ছোট ছোট তথ্য — API, মডেল আর মোড। হেডার থাকে উপরে, প্রম্পট কার্ড থাকে নিচে, তাই পুরো স্ক্রিনটি একসাথে পড়া যায়:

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

মাসকটটি `assets/veronica-mascot.png` থেকে এসেছে। টার্মিনাল PNG দেখাতে পারে না, তাই ছবিটি **হাফ-ব্লক**ে ছোট করা হয় — একটি ক্যারেক্টার সেলে দুটি পিক্সেল থাকে, উপরেরটা ফোরগ্রাউন্ড রঙে, নিচেরটা ব্যাকগ্রাউন্ড রঙে। রূপান্তরটা হয় একটি কমিট করা স্ক্রিপ্টে (`node scripts/render-mascot.mjs assets/veronica-mascot.png 10`), রানটাইমে কখনো নয়: ২.৩ MB PNG npm প্যাকেজে থাকে না, শুধু ছোট জেনারেট করা গ্রিডটি যায়।

বক্সটি টার্মিনালের সাথে **মানিয়ে নেয়, ভাঙে না**। মাসকট আগে বাদ পড়ে (সবচেয়ে লম্বা অংশ), তারপর মডেলের নোট, তারপর ক্রেডিট, তারপর তথ্যের লাইন; বড় ওয়ার্ডমার্ক সবার শেষে বাদ পড়ে — চওড়া টার্মিনালে সেটি এক লাইনে, মাঝারি টার্মিনালে দুই শব্দে স্তূপ, সরু টার্মিনালে সাধারণ রঙিন নামে। কোনো লাইন কখনো wrap হয় না, কারণ wrap হলে প্রম্পট কার্ড স্ক্রিনের বাইরে চলে যেত।

**কোনো ব্লকিং উইজার্ড নেই**। `/api` টাইপ করুন, কীটি পেস্ট করুন, এবং টুলটি আপনার জন্য একটি মডেল বেছে নেবে — তারপর আপনার API-এর ক্যাটালগ খুলবে যাতে আপনি অন্য একটি বেছে নিতে পারেন:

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

কীটি নিজেই বলে দেয় কোন API তা ইস্যু করেছে — `nvapi-…` হলো NVIDIA NIM, `sk-or-v1-…` হলো OpenRouter, `sk-ant-…` হলো Anthropic, `hf_…` হলো Hugging Face। Veronica Code ওই প্রিফিক্সটি **আপনার নিজের মেশিনেই** পড়ে এবং সেই API-তেই নিজেকে ফিরিয়ে দেয়, তাই আপনি যে মডেলগুলো দেখেন এবং হেডারে যে নাম দেখেন — সেটি আপনার কীটি দেওয়া API-রই। যে কী নিজে কোনো API বলে না, তাকে কখনো অনুমান করা হয় না; বদলে অ্যাপটি জিজ্ঞেস করে (দেখুন [কী থেকে API শনাক্ত হয়](#কী-থেকে-api-শনাক্ত-হয়))।

হেডারে ব্যানারের একই চিহ্নটি থাকে: নামটি **বর্ণিল** রঙে, হেডারের আকারে লেখা হয়, এবং তার নিচের লাইনটি আসলে ব্যবহৃত API-র নাম বলে।

কীটি প্ল্যাটফর্ম-নেটিভ কনফিগ ডিরেক্টরিতে **শুধুমাত্র মালিকের অনুমতি (0600)** সহ সংরক্ষণ করা হয়। এটি কখনো প্রিন্ট করা হয় না, কখনো লগ করা হয় না এবং আপনি যে হোস্টটি স্বীকার করেননি সেখানে কখনো পাঠানো হয় না।

পরিবর্তে নির্দেশিত সংস্করণটি চান? `/setup` সম্পূর্ণ উইজার্ডটি খোলে — কিছু সংরক্ষণ করার আগে প্রদানকারী, কী, এন্ডপয়েন্ট, মডেল এবং একটি সংযোগ পরীক্ষা।

| প্রথম রান | কী টাইপ করবেন |
| --- | --- |
| দ্রুত উপায় (প্রস্তাবিত) | `/api` → কীটি পেস্ট করুন → আপনার জন্য মডেলটি বেছে নেওয়া হবে |
| একটি নির্দিষ্ট প্রদানকারী | `/api anthropic` → কীটি পেস্ট করুন → আপনার জন্য মডেলটি বেছে নেওয়া হবে |
| নির্দেশিত উইজার্ড | `/setup` → প্রদানকারী → কী → এন্ডপয়েন্ট → মডেল → পরীক্ষা |

যখন খুশি মডেলটি পরিবর্তন করুন: `/models` একটি অনুসন্ধান ক্ষেত্র সহ আপনার API-এর ক্যাটালগ খোলে, `/use 3` নম্বর অনুযায়ী একটি বেছে নেয়, `/model <id>` সরাসরি সেট করে।

### মডেল পিকার

`/models` (এবং আর্গুমেন্ট ছাড়া `/model`) এখনই কনফিগার করা API-এর ক্যাটালগ খোলে:

- শিরোনামে **API-এর নাম এবং মডেলের মোট সংখ্যা** দেখানো হয়;
- টাইপ করলে তালিকাটি ফিল্টার হয় — মিলের সংখ্যা মোট সংখ্যার পাশে দেখানো হয়;
- `↑` / `↓` সরায়, `Enter` নির্বাচন করে, `Esc` পিকারটি বন্ধ করে এবং বর্তমান মডেলটি রাখে;
- নির্বাচিত মডেলটি কনফিগ ফাইলে লেখা হয়, তাই পরবর্তী সেশনটি সেটি দিয়েই শুরু হয়।

ইনপুটের নিচের কার্ডটি সবসময় **প্রকৃত API**, **প্রকৃতপক্ষে পাঠানো মডেল** এবং **টাস্কটি যে ফোল্ডারটি স্পর্শ করবে** তা দেখায় — `Build · project · openai/gpt-4o-mini · OpenRouter`। কোনো পরিচিত প্রদানকারী নয় এমন একটি এন্ডপয়েন্টের জন্য, পরিবর্তে এর হোস্ট দেখানো হয়: `Build · project · my-model · api.example.com`।

## 6. Veronica Code ব্যবহার করা

TUI হলো একটি একক স্ক্রিন যেখানে চারটি ব্যান্ড এবং একটি ভাসমান প্রম্পট রয়েছে:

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

- **শীর্ষ বার** — নাম, মোড, লাইভ স্ট্যাটাস, API, মডেল এবং ওয়ার্কস্পেস।
- **পাইপলাইন স্ট্রিপ** — `Planner › Coder › Reviewer › Executor`, সক্রিয় ধাপটি ঘুরতে থাকে এবং সম্পন্ন ধাপগুলো সবুজ হয়ে যায়। দ্বিতীয় লাইনটি **চলমান ধাপের লাইভ কার্যকলাপ** দেখায়, যাতে স্ক্রল না করেই এজেন্টদের কাজ দেখা যায়।
- **ট্রান্সক্রিপ্ট** — প্রতিটি লাইন তার উৎস দিয়ে ট্যাগ করা থাকে (`you`, `planner`, `tool`, অনুমোদনের জন্য `▲`, সাফল্যের জন্য `✓`)। একটি দীর্ঘ উত্তর লাইন ধরে ধরে দেখানো হয় এবং প্যানটি তার শেষ অংশ দৃশ্যমান রাখে। প্রতিটি ফাইল লেখা তার **পরম পাথ** সহ ছাপানো হয় এবং চূড়ান্ত সারসংক্ষেপে তালিকাটি আবার দেখানো হয়, যাতে তৈরি করা ফাইলটি সবসময় খুঁজে পাওয়া যায়।
- **প্রম্পট কার্ড** — ইনপুটটি তার কমলা অ্যাকসেন্ট বার সহ, সাথে মোড, ফোল্ডার, মডেল এবং API-এর নাম।
- **ইঙ্গিত ও ফুটার** — বর্তমান অবস্থার জন্য কীসমূহ, ওয়ার্কস্পেস এবং সংস্করণ।
- **সাইডবার** (শুধুমাত্র প্রশস্ত টার্মিনালের জন্য) — সেশন, পাইপলাইন, প্রসঙ্গ, রানের মাধ্যমে পরিবর্তিত ফাইলসমূহ এবং প্রোভাইডার।

লেআউটটি আঁকার আগে মাপা হয়, যাতে প্রম্পট কার্ড এবং অনুমোদন ডায়ালগ কখনোই টার্মিনালের নিচের অংশ থেকে ঠেলে বেরিয়ে না যায়। প্রতিটি ব্যান্ড তার লেখাকে মোড়ানো না করে তার প্রাপ্ত প্রস্থ অনুযায়ী কেটে দেয়, এবং স্প্ল্যাশটি মানিয়ে নেয়: প্রশস্ত স্ক্রিনে একটি বড় ব্যানার, মাঝখানে স্তূপ করা দুটি শব্দ, এবং সংকীর্ণ স্ক্রিনে সাধারণ নামটি।

### মোডসমূহ

| মোড | কী ঘটে |
| --- | --- |
| **Build** | সম্পূর্ণ পাইপলাইন: পরিকল্পনা → কোড → পর্যালোচনা → টেস্টগুলো চালানো — কিন্তু শুধুমাত্র সেই অনুরোধের জন্য যা সত্যিই কাজ করতে বলে; একটি প্রশ্নের উত্তর Planner দেন |
| **Ask** | একটি উত্তর, কোনো টুল নেই, কিছুই লেখা বা চালানো হয় না |
| **Plan** | শুধুমাত্র Planner — একটি পরিকল্পনা, কোনো লেখা নেই এবং কোনো কমান্ড নেই |

`Shift+Tab` মোড পরিবর্তন করে; প্রম্পট কার্ডটি সবসময় সক্রিয় মোডটি দেখায়।

### কীসমূহ

| কী | কার্যকলাপ |
| --- | --- |
| `Enter` | প্রম্পট পাঠানো / একটি ফিল্ড নিশ্চিত করা |
| `/` বা `Ctrl+P` | কমান্ড প্যালেট খোলা |
| `Tab` | নির্বাচিত কমান্ডটি সম্পূর্ণ করা |
| `↑` / `↓` | প্রম্পট ইতিহাসের মধ্য দিয়ে (এবং প্যালেটের মধ্য দিয়ে) চলাচল করা |
| `←` / `→` | প্রম্পটের ভিতরে ক্যারেট সরানো |
| `Ctrl+U` | প্রম্পট মুছে ফেলা |
| `Ctrl+A` / `Ctrl+E` | প্রম্পটের শুরু / শেষে লাফ দেওয়া |
| `PageUp` / `PageDown` | ট্রান্সক্রিপ্ট স্ক্রল করা |
| `Shift+Tab` | মোড পরিবর্তন করা (Build → Asking → Talking) |
| `Ctrl+C` | চলমান পাইপলাইন বাতিল করা (নিষ্ক্রিয় থাকলে আবার চাপলে প্রস্থান করা হবে) |
| `y` / `n` | একটি অপেক্ষমাণ ফাইল লেখা বা কমান্ড অনুমোদন বা অস্বীকার করা |

### স্ল্যাশ কমান্ড (স্কিলসমূহ)

প্যালেট খুলতে `/` টাইপ করুন, অথবা `Ctrl+P`। প্রতিটি কমান্ড এক লাইনের বিবরণ সহ তালিকাভুক্ত করা আছে।

| গ্রুপ | কমান্ডসমূহ |
| --- | --- |
| **সেশন** | `/help` `/skills` `/status` `/doctor` `/context` `/history` `/clear` `/quit` `/version` `/setup` `/skill` |
| **প্রোভাইডার** | `/providers` `/provider` `/endpoint` `/models` `/use` `/model` `/key` `/api` `/save` `/allowhost` |
| **ওয়ার্কস্পেস** | `/workspace` `/files` `/read` `/diff` `/git` `/run` `/test` |
| **এজেন্টসমূহ** | `/plan` `/ask` `/review` `/explain` |
| **বিল্ড স্কিলসমূহ** | `/web` `/site` `/app` `/uiux` `/integrate` `/fix` `/init` |
| **আপনার নিজের** | আপনার লেখা বা ইনস্টল করা প্রতিটি স্কিল, তার নাম অনুযায়ী |

| কমান্ড | এটি কী করে |
| --- | --- |
| `/status` | প্রোভাইডার, মডেল, এন্ডপয়েন্ট, ওয়্যার ফরম্যাট, ওয়ার্কস্পেস এবং কনফিগ পাথ |
| `/doctor` | কনফিগারেশন, হোস্ট ট্রাস্ট এবং সংযোগ পরীক্ষা করা |
| `/providers` | প্রতিটি অন্তর্নির্মিত প্রোভাইডার প্রিসেট তালিকাভুক্ত করা |
| `/provider <id\|url> [style] [auth]` | প্রোভাইডার, এন্ডপয়েন্ট, ওয়্যার ফরম্যাট এবং ক্রেডেনশিয়াল স্টাইল পরিবর্তন করা |
| `/endpoint [url]` | API এন্ডপয়েন্ট দেখানো বা সেট করা |
| `/models` | API-এর ক্যাটালগ খোলা — মোট সংখ্যা, একটি অনুসন্ধান ফিল্ড এবং তালিকা |
| `/use <n\|id>` | সংখ্যা (`/models` থেকে) বা id দ্বারা একটি মডেলে পরিবর্তন করা |
| `/model [id]` | ক্যাটালগ খোলা, অথবা একটি id দেওয়া হলে সরাসরি মডেল সেট করা |
| `/api [provider]` | **সহজ উপায়** — কী চাওয়া, তা সংরক্ষণ করা এবং একটি মডেল বেছে নেওয়া |
| `/key` | API কী সেট করা (মাস্ক করা, স্থানীয়ভাবে সংরক্ষিত, কখনো ছাপানো হয় না) |
| `/setup` | সম্পূর্ণ সেটআপ উইজার্ড খোলা (প্রোভাইডার, কী, এন্ডপয়েন্ট, মডেল, টেস্ট) |
| `/save` | প্রোভাইডার, এন্ডপয়েন্ট এবং মডেল স্থানীয়ভাবে সংরক্ষণ করা |
| `/allowhost <host>` | একটি হোস্টকে স্বীকৃতি দেওয়া যাতে কীটি সেখানে পাঠানো যায় |
| `/workspace [path]` | এজেন্টরা যে ফোল্ডারে কাজ করে সেটি দেখান বা পরিবর্তন করুন (কোনো আর্গুমেন্ট না দিলে চুজার খুলবে) |
| `/web <what>` | প্রি-ইনস্টল করা ব্রিফ: একটি সম্পূর্ণ রেসপন্সিভ ওয়েবসাইট তৈরি করুন |
| `/site <what>` | `/web` এর অ্যালিয়াস |
| `/app <what>` | একটি সম্পূর্ণ কার্যকর ওয়েব অ্যাপ্লিকেশন তৈরি করুন |
| `/uiux <what>` | বর্তমান প্রজেক্টের UI/UX অডিট করুন এবং উন্নত করুন |
| `/integrate <api>` | সার্ভারে রাখা কী দিয়ে একটি বাহ্যিক API সংযুক্ত করুন |
| `/fix <what>` | বর্তমান প্রজেক্টে একটি বাগ পুনরুৎপাদন করুন এবং ঠিক করুন |
| `/init` | রিপোজিটরি বিশ্লেষণ করুন এবং এজেন্টদের জন্য একটি `AGENTS.md` লিখুন |
| `/files [dir]` | ওয়ার্কস্পেসের ফাইলগুলো তালিকাভুক্ত করুন |
| `/read <path>` | ওয়ার্কস্পেস থেকে একটি ফাইল দেখান |
| `/diff` | কমিট করা হয়নি এমন পরিবর্তনগুলো দেখান (রিড-অনলি git) |
| `/git <args>` | একটি রিড-অনলি git কমান্ড চালান |
| `/run <command>` | অনুমোদন প্রম্পটের **পরে** একটি অনুমোদিত তালিকাভুক্ত কমান্ড চালান |
| `/test` | অনুমোদন প্রম্পটের পরে প্রজেক্টের টেস্ট কমান্ড চালান |
| `/plan <task>` | শুধু Planner এজেন্ট চালান — কোনো লেখা হবে না |
| `/ask <question>` | মডেলকে একটি প্রশ্ন করুন — কোনো টুল নেই, কোনো পরিবর্তন নেই |
| `/review [task]` | বর্তমান ওয়ার্কস্পেসের উপর Reviewer এজেন্ট চালান |
| `/explain <path>` | ওয়ার্কস্পেসের একটি ফাইল ব্যাখ্যা করুন |
| `/skill new\|install\|list\|remove` | আপনার নিজের স্কিলসমূহ পরিচালনা করুন (নিচে দেখুন) |

যে স্কিলগুলো ফাইলসিস্টেম স্পর্শ করে বা একটি কমান্ড চালায়, সেগুলো এজেন্টদের মতো একই নীতি এবং একই অনুমোদন গেটের মধ্য দিয়ে যায়।

### আপনার নিজের স্কিলসমূহ

একটি স্কিল হলো নাম এবং একটি নির্দেশনা সহ একটি ছোট markdown ফাইল। আপনি একটি লিখুন, অথবা একটি ডাউনলোড করুন, এবং এটি একটি কমান্ড হয়ে যাবে যা আপনি এর নাম দিয়ে চালাতে পারবেন।

```
/skill new deploy
created …/veronica-code/skills/deploy.md
Edit the file, then run it with /deploy.
```

দুটি ফরম্যাট গ্রহণ করা হয় — front matter সহ markdown, অথবা সাধারণ JSON:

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

| কমান্ড | এটি কী করে |
| --- | --- |
| `/skill new <name>` | আপনার গ্লোবাল স্কিলস ফোল্ডারে একটি টেমপ্লেট তৈরি করুন |
| `/skill install <path\|https-url>` | একটি ফাইল থেকে বা ডাউনলোড থেকে একটি স্কিল কপি করুন |
| `/skill list` | আপনার নিজের স্কিলসমূহ দেখান |
| `/skill remove <name>` | সেগুলোর মধ্যে একটি মুছে ফেলুন |

এগুলো কোথায় থাকে:

| স্কোপ | অবস্থান |
| --- | --- |
| গ্লোবাল (সব প্রজেক্ট) | `<config dir>/skills/` |
| প্রজেক্ট (শুধু এই ফোল্ডার) | `<workspace>/.veronica/skills/` |

একই নামের গ্লোবাল স্কিলের চেয়ে একটি প্রজেক্ট স্কিল প্রাধান্য পায়। ডাউনলোডগুলো `https://`-এ সীমাবদ্ধ, ফাইলটি 256 KB-এর চেয়ে বড় হতে পারবে না এবং নামটি অবশ্যই একটি সাধারণ ছোট হাতের শব্দ হতে হবে — যাতে একটি ডাউনলোড করা স্কিল অপ্রত্যাশিত কিছু চোরাচালান করতে না পারে। আপনার স্কিলগুলো বিল্ট-ইন স্কিলগুলোর মতো একই রেজিস্ট্রিতে নিবন্ধিত হয়: এগুলো প্যালেটে, `/help`-এ দেখা যায় এবং এগুলো নাম দিয়ে চলে।

### প্রি-ইনস্টল করা বিল্ড স্কিলসমূহ

এগুলো প্রতিটি ইনস্টলের সাথে আসে, তাই একটি নতুন সেশন লম্বা ব্যাখ্যা ছাড়াই সত্যিকারের কিছু তৈরি করতে পারে:

| স্কিল | এটি পাইপলাইনে যে ব্রিফ দেয় |
| --- | --- |
| `/web <idea>` | একটি সম্পূর্ণ রেসপন্সিভ সাইট: সিম্যান্টিক HTML, আধুনিক CSS, অ্যাক্সেসযোগ্য JS, আসল কনটেন্ট, কোনো প্লেসহোল্ডার নেই |
| `/app <idea>` | একটি সম্পূর্ণ ওয়েব অ্যাপ: লোডিং/খালি/ত্রুটি অবস্থা, যাচাই করা ফর্ম, স্থায়ী ডেটা, সার্ভার-সাইড সিক্রেট |
| `/uiux <focus>` | বিদ্যমান UI পড়ুন, আসল সমস্যাগুলো চিহ্নিত করুন, তারপর সমাধানগুলো বাস্তবায়ন করুন |
| `/integrate <api>` | কী-এর জন্য একটি সার্ভার-সাইড প্রক্সি, যাচাই করা রিকোয়েস্ট, টাইমআউট, ফলব্যাক অবস্থা |
| `/fix <bug>` | কোড থেকে পুনরুৎপাদন করুন, সবচেয়ে ছোট সঠিক পরিবর্তন করুন, যাচাই করুন |
| `/init` | রিপোজিটরি পড়ুন এবং আসল কমান্ড ও কনভেনশন সহ একটি `AGENTS.md` লিখুন |

এগুলো স্বাভাবিক চার-এজেন্ট পাইপলাইনের মধ্য দিয়ে চলে, তাই অনুমোদন গেট এখনো প্রতিটি লেখার ক্ষেত্রে প্রযোজ্য। ব্রিফগুলো একবার চালানোর মধ্যেই **সম্পূর্ণ** প্রথম সংস্করণ চায়; পরিমার্জন আসে এটি কাজ করার পরে।

### প্রজেক্টের নির্দেশনা এবং `@file` উল্লেখ

প্রথম টার্নের আগে, প্রতিটি এজেন্ট প্রজেক্টের নিজস্ব নির্দেশনা ফাইলটি পড়ে, এই ক্রমে:

1. `AGENTS.md`
2. `VERONICA.md`
3. `.veronica/instructions.md`

মডেলের অনুসরণ করা উচিত এমন বিল্ড কমান্ড, টেস্ট কমান্ড এবং কনভেনশনের জন্য এগুলো ব্যবহার করুন। `/init` আপনার জন্য প্রথমটি লিখে দেয়। টেক্সটটি অন্য প্রতিটি ফাইলের মতো একই ওয়ার্কস্পেস গার্ডের মধ্য দিয়ে পড়া হয়, তাই একটি symlink ফোল্ডারের বাইরে থেকে একটি ফাইল টেনে আনতে পারে না।

একটি টাস্কে সেই ফাইলের কনটেন্ট সংযুক্ত করতে একটি প্রম্পটে যেকোনো জায়গায় `@src/App.tsx` টাইপ করুন। সর্বোচ্চ পাঁচটি ফাইল সংযুক্ত করা হয়, প্রতিটি 12,000 অক্ষরে কাটা হয়; একই পাথ নিয়ম প্রযোজ্য (কোনো সিক্রেট নেই, ওয়ার্কস্পেস থেকে বেরিয়ে যাওয়া নেই)।

## 7. প্রোভাইডার এবং মডেল

Veronica Code কার সাথে কথা বলছেন তা নিয়ে মাথা ঘামায় না। এটি **তিনটি ওয়্যার ফরম্যাট** এবং
**একটি ক্রেডেনশিয়াল সংযুক্ত করার চারটি উপায়** জানে, এবং এটি এমন প্রোভাইডারদের জন্য প্রিসেট নিয়ে আসে যেগুলো
মানুষ আসলে ব্যবহার করে।

| ওয়্যার ফরম্যাট | অনুরোধ | প্রতিক্রিয়া |
| --- | --- | --- |
| `openai` | `POST /chat/completions` | `choices[0].message.content` |
| `anthropic` | `POST /messages` | `content[].text` |
| `gemini` | `POST /models/{model}:generateContent` | `candidates[0].content.parts[].text` |

| ক্রেডেনশিয়াল স্টাইল | কীভাবে কী পাঠানো হয় |
| --- | --- |
| `bearer` | `Authorization: Bearer …` |
| `x-api-key` | `x-api-key: …` (অথবা Gemini-এর জন্য `x-goog-api-key`) |
| `api-key` | `api-key: …` |
| `query` | `?key=…` |

| প্রিসেট | এন্ডপয়েন্ট | ফরম্যাট | ক্রেডেনশিয়াল |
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
| Ollama | `http://127.0.0.1:11434/v1` | openai | bearer (ঐচ্ছিক) |
| LM Studio | `http://127.0.0.1:1234/v1` | openai | bearer (ঐচ্ছিক) |
| Custom | *আপনার এন্ডপয়েন্ট* | তিনটির যেকোনো একটি | চারটির যেকোনো একটি |

তালিকায় নেই এমন যেকোনো কিছু এখনও কাজ করে — **Custom** বেছে নিন এবং ফরম্যাট ও ক্রেডেনশিয়াল স্টাইল বেছে নিন:

```bash
veronica --provider custom \
     --base-url https://my-gateway.internal/v1 \
     --api-style anthropic --auth-style bearer \
     --model my-model --configure
```

অথবা TUI-এর ভিতরে:

```
/provider https://my-gateway.internal/v1 anthropic bearer
```

ফরম্যাট এবং ক্রেডেনশিয়াল স্টাইল দেওয়া না থাকলে URL থেকে শনাক্ত করা হয়, এবং অপারেশন পাথ
(`…/v1/chat/completions`) এখনও রয়েছে এমন পেস্ট করা URL স্বাভাবিক করা হয়। প্রথম এন্ডপয়েন্ট আকৃতি 404 দিয়ে উত্তর দিলে,
ক্লায়েন্ট `/v1` যোগ করে আবার চেষ্টা করে, তাই `https://host` এবং
`https://host/v1` উভয়ই কাজ করে। মডেল ক্যাটালগ ছাড়া কোনো প্রোভাইডার একটি সতর্কতা, ত্রুটি নয় — `/model <id>` দিয়ে মডেল আইডি সেট করুন।

Gemini-এর কী একটি হেডার হিসেবে পাঠানো হয়, কখনোই কোয়েরি প্যারামিটার হিসেবে নয়, তাই এটি অ্যাক্সেস লগ বা `Referer` হেডারে ফাঁস হয় না।

প্রোভাইডার বা মডেল বদলানো তাৎক্ষণিক এবং এর জন্য পুনরায় চালু করার প্রয়োজন হয় না। API-এর
ক্যাটালগ API থেকেই আনা হয়, তাই এটি সবসময় *আপনার* অ্যাকাউন্ট ব্যবহার করতে পারে এমন
মডেলগুলো দেখায়:

```
/models
╭────────────────────────────────────────────────────────────────────────────╮
│ models OpenRouter  431 total                                                 │
│ search gpt▌                                                                  │
│ ❯ gpt-4o-mini                          128k                                   │
│   gpt-4.1-mini                         128k                                   │
╰────────────────────────────────────────────────────────────────────────────╯
```

অনুসন্ধান করতে টাইপ করুন, সরাতে `↑` / `↓`, মডেল ব্যবহার করতে `Enter`, বর্তমানটি রাখতে `Esc`। পুরনো নম্বরযুক্ত তালিকা এখনও কাজ করে: `/use 3` ক্যাটালগের তৃতীয় মডেলটি বেছে নেয়।

একটি **কাস্টম** এন্ডপয়েন্ট একবার স্বীকার করতে হয়, কারণ আপনি বেছে নেননি এমন কোনো হোস্টে ক্রেডেনশিয়াল কখনোই পাঠানো উচিত নয়:

```bash
veronica --allow-host my-gateway.internal
# or
export VERONICA_ALLOW_HOST=my-gateway.internal
# or inside the TUI
/allowhost my-gateway.internal
```

লুপব্যাক ঠিকানা (`127.0.0.1`, `localhost`) স্বয়ংক্রিয়ভাবে বিশ্বস্ত হয়, যা স্থানীয় মডেলগুলোকে কোনো অতিরিক্ত আনুষ্ঠানিকতা ছাড়াই কাজ করতে দেয়।

### কী থেকে API শনাক্ত হয়

বেশিরভাগ প্রোভাইডার নিজের সার্ভিসের নাম কী-এর ভিতরেই রেখে দেয়:

| কী যেভাবে শুরু হয় | API |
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

এমন একটি কী পেস্ট করলে অ্যাপটি প্রিফিক্সটি **স্থানীয়ভাবে** পড়ে — মেশিন থেকে কোনো অনুরোধ বের হয় না — এবং সেই API-তে চলে যায়: এন্ডপয়েন্ট, মডেল তালিকা এবং হেডারের নাম সবই কী অনুযায়ী বদলে যায়:

```
/api
└─ Paste your API key. It is masked while you type, stored locally and never printed.
   ▌ API key for NVIDIA NIM: ••••••••••••••••••••••••••
   ✓ This key belongs to NVIDIA NIM — the app switched to it.
```

দুটি নিয়ম এটিকে নিরাপদ রাখে:

- **যে কী কিছু বলে না, তাকে কখনো অনুমান করা হয় না।** অনেক প্রোভাইডার সাধারণ `sk-…` প্রিফিক্স ভাগ করে ব্যবহার করে, তাই অ্যাপটি আপনার হয়ে কোনোটি বেছে নেয় না — বরং জিজ্ঞেস করে। কী-প্রম্পট খোলা থাকাকালীন `Ctrl+G` চাপলে প্রোভাইডার তালিকা আসে, আর আপনার পেস্ট করা কী হারিয়ে যায় না।
- **কী কখনোই এমন হোস্টে যায় না যেটা আপনি বেছে নেননি।** শনাক্তকরণ আপনার মেশিনে একটি প্রিফিক্স পরীক্ষা, আপনার ক্রেডেনশিয়াল দিয়ে এক ডজন প্রোভাইডারে ছুঁড়ে দেওয়া নয়।

API কীটি প্রত্যাখ্যান করলে পুরনো API-র মডেল তালিকা সাথে সাথে মুছে যায়, অ্যাপটি বলে দেয় কোন API কীটি প্রত্যাখ্যান করেছে এবং প্রোভাইডার তালিকা খুলে দেয় — তাই অন্য API-র মডেল কখনো স্ক্রিনে আটকে থাকতে পারে না।

### রাউটার: একটি কী থেকে একটি রিকোয়েস্ট কীভাবে হয়

"কোন API এটা, আর কীভাবে কথা বলব" — পুরো ব্যাপারটা একটি মডিউলে (`src/llm/router.ts`)। এটি সম্পূর্ণ in-memory: কোনো ডেটাবেস নেই, ডিস্কে কোনো cache নেই, প্রসেস শেষ হলে কিছুই থেকে যায় না।

| ধাপ | যা হয় |
| --- | --- |
| **কী পরীক্ষা** | কী-এর প্রিফিক্স আপনার **মেশিনেই** পড়া হয়: `nvapi-` → NVIDIA NIM, `sk-ant-` → Anthropic, `sk-or-v1-` → OpenRouter, `gsk_` → Groq, `hf_` → Hugging Face, `aiza` → Gemini। প্রিফিক্স-টেবিল প্রোভাইডার প্রিসেটের সাথে জোড়া লাগে, তাই রেজিস্ট্রিতে **base URL**, **ওয়্যার ফরম্যাট** আর ক্রেডেনশিয়ালের **হেডার** সব থাকে। |
| **ফলব্যাক** | যে কী নিজের প্রোভাইডারের নাম বলে না, তাকে **OpenAI-সমর্থিত** ধরে নেওয়া হয় এবং আপনার বেছে নেওয়া এন্ডপয়েন্টেই যাচাই করা হয়: রাউটার `/models` আর `/v1/models` — দুটোই একসাথে — জিজ্ঞেস করে মডেলযুক্ত উত্তরটি নেয়। কী কখনোই এক ডজন হোস্টে ছুঁড়ে দেওয়া হয় না — শুধু একটি এন্ডপয়েন্ট, আপনারটাই। সেই এন্ডপয়েন্ট কীটি প্রত্যাখ্যান করলে প্রোভাইডার তালিকা খুলে যায়। |
| **সমান্তরাল ফেচ** | এন্ডপয়েন্টের দুই ধরনের ক্যাটালগ একসাথে চাওয়া হয়, তাই `/v1/models` দেওয়া প্রোভাইডারকে আগে `/models` ব্যর্থ হওয়ার জন্য অপেক্ষা করতে হয় না। |
| **নরমালাইজেশন** | `data`, `models`, `result`, `items`, খালি অ্যারে, `models/<id>` নাম, পাঁচ রকমের নামে context window — সব উত্তর একই ধরনের মডেল তালিকায় আসে, তাই পিকারকে কখনোই জানতে হয় না কে এটা ছেপেছে। |

রাউটার কখনো কিছু বানিয়ে বসায় না: প্রোভাইডার যা প্রকাশ করেনি (মডেল আইডি, নাম বা context window) — সেটা স্ক্রিনে দেখানো হয় না।

## 8. কমান্ড-লাইন বিকল্পসমূহ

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

ইচ্ছাকৃতভাবে **কোনো `--api-key` ফ্ল্যাগ নেই**: কমান্ড লাইনে থাকা একটি কী শেল হিস্ট্রিতে এবং প্রসেস লিস্টে চলে যায়। উইজার্ড, `/key`, অথবা পরিবেশ ভেরিয়েবল ব্যবহার করুন:

```bash
VERONICA_API_KEY='…' veronica --provider openrouter \
  --base-url https://openrouter.ai/api/v1 \
  --model openai/gpt-4o-mini --configure
```

`--configure` কীটিকে প্ল্যাটফর্ম কনফিগ ফাইলে `0600` মোডে লেখে এবং কখনোই এটি প্রিন্ট করে না।

## 9. কনফিগারেশন

| প্ল্যাটফর্ম | অবস্থান |
| --- | --- |
| macOS | `~/Library/Application Support/veronica-code/config.json` |
| Linux | `$XDG_CONFIG_HOME/veronica-code/config.json` (অথবা `~/.config/…`) |
| Windows | `%APPDATA%\veronica-code\config.json` |

ফাইলটিতে প্রোভাইডার, এন্ডপয়েন্ট, মডেল, স্বীকৃত হোস্টসমূহ এবং API কী থাকে। এটি `0600` মোডে তৈরি করা হয়।

### পরিবেশ ভেরিয়েবলসমূহ

| ভেরিয়েবল | উদ্দেশ্য |
| --- | --- |
| `VERONICA_API_KEY` | API কী (সংরক্ষিত মানের উপর প্রাধান্য পায়) |
| `VERONICA_PROVIDER` | `openrouter`, `openai`, `anthropic`, `gemini`, `custom` |
| `VERONICA_BASE_URL` | এন্ডপয়েন্ট |
| `VERONICA_MODEL` | মডেল আইডি |
| `VERONICA_ALLOW_HOST` | স্বীকৃত হোস্টসমূহের কমা-বিভক্ত তালিকা |
| `VERONICA_LOG_LEVEL` | `debug`, `info`, `warn`, `error` |

অগ্রাধিকার: **কমান্ড লাইন → পরিবেশ → কনফিগ ফাইল → প্রোভাইডার ডিফল্ট।**

## 10. ডেভেলপমেন্ট

```bash
npm install
npm run build       # tsc → dist/
npm test            # build + unit tests
npm run typecheck   # tsc --noEmit
```

### প্রকল্পের কাঠামো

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
                        workspace picker, splash, setup wizard
  version.ts            the package version, read without importing the CLI
scripts/
  clean.mjs             removes dist/
  run-tests.mjs         runs the compiled test files
  postbuild.mjs         shebang + executable bit for the bin entry
  translate-readme.mjs  translates README.md into another language
tests/                  node:test suites
```

### টেস্টিং

```bash
npm test
```

স্যুটগুলো কমান্ড পলিসি, পাথ কনটেইনমেন্ট এবং সিমলিংক এস্কেপ, সংবেদনশীল-ফাইল প্রত্যাখ্যান, এন্ডপয়েন্ট ট্রাস্ট, পরিবেশ ফিল্টারিং, এজেন্ট JSON পার্সার, পাইপলাইনের শুধু-সামনের দিকে ট্রানজিশন, প্রোভাইডার অ্যাডাপ্টারসমূহ (তিনটি ওয়্যার ফরম্যাট এবং চারটি ক্রেডেনশিয়াল স্টাইলই), স্কিল রেজিস্ট্রি, আপনার নিজের স্কিলসমূহ, প্রি-ইনস্টল করা বিল্ড ব্রিফসমূহ, ওয়ার্কস্পেস পিকার নিয়মাবলী, ওয়ার্ডমার্ক, মডেল পিকার, পরিমাপ করা লেআউট (প্রতিটি ব্যান্ড মানানসই হয়, এমনকি 20×8-এও এবং রিসাইজের সময়ও) এবং টেক্সট ফিটিং যা লেআউটকে র‍্যাপ হওয়া থেকে বিরত রাখে, তা কভার করে।

ইন্টারফেসটি নিজেই একটি আসল টার্মিনালের বিপরীতে যাচাই করা হয়, কোনো মকের বিপরীতে নয়: একটি PTY হার্নেস তৈরি করা CLI-কে একটি লোকাল ফেক প্রোভাইডারের বিপরীতে চালায় এবং র বাইট স্ট্রিমের উপর অ্যাসার্ট করে। এটি উভয় দিক থেকে অনুমোদন গেট কভার করে (অনুমোদন ফাইলটি লেখে এবং কমান্ডটি চালায়, প্রত্যাখ্যান কিছুই লেখে না), মাস্ক করা কী সহ `/api` ফ্লো, অনুসন্ধানযোগ্য মডেল পিকার (খোলা, গণনা, অনুসন্ধান, নির্বাচন, সংরক্ষণ, পুনরায় খোলা), 130×40-এ স্প্ল্যাশ এবং সংকীর্ণ 40×24 লেআউট। একটি পৃথক পরিমাপ কমান্ড প্যালেটে টাইপ করে এবং প্রতিটি কীস্ট্রোকের আগে ও পরে রেন্ডার করা সারিগুলো তুলনা করে, এভাবেই প্যালেট ফ্লিকার ধরা পড়েছিল এবং ঠিক করা হয়েছে বলে প্রমাণিত হয়েছিল।

### অনুবাদসমূহ

ইংরেজি README হলো সত্যের উৎস। অনুবাদ ফাইলগুলো এর পাশে থাকে:

| ভাষা | ফাইল |
| --- | --- |
| ইংরেজি | [`README.md`](README.md) |
| সরলীকৃত চীনা | [`README.zh-CN.md`](README.zh-CN.md) |
| ব্রাজিলীয় পর্তুগিজ | [`README.pt-BR.md`](README.pt-BR.md) |
| বাংলা | [`README.bn.md`](README.bn.md) |

আরেকটি ভাষা যোগ করতে, কনফিগার করা মডেলটি ব্যবহার করুন:

```bash
npm run translate-readme -- --lang zh-CN
npm run translate-readme -- --lang pt-BR --force
npm run translate-readme -- --all
```

স্ক্রিপ্টটি README-কে টপ-লেভেল হেডিংগুলোতে বিভক্ত করে (কখনোই কোনো কোড ফেন্সের ভিতরে নয়), প্রতিটি অংশ অনুবাদ করে, যাচাই করে যে কোড ফেন্স এবং হেডিংয়ের সংখ্যা পরিবর্তিত হয়নি, এবং ফলাফলটি অ্যাটমিকভাবে লেখে। এটি কখনোই API কী প্রিন্ট করে না। পরিচিত ভাষা কোডগুলো `scripts/translate-readme.mjs`-এর শীর্ষে থাকে।

### কেন এই আকৃতি

[`docs/HYBRID-NOTES.md`](docs/HYBRID-NOTES.md) রেকর্ড করে যে [opencode](https://github.com/anomalyco/opencode), [Kimi Code](https://github.com/MoonshotAI/kimi-code) এবং [DeepSeek Coder](https://github.com/deepseek-ai/deepseek-coder)-এ কী অধ্যয়ন করা হয়েছিল, কোন ধারণাগুলো গৃহীত হয়েছিল এবং কোনগুলো ইচ্ছাকৃতভাবে বাদ দেওয়া হয়েছিল। [`SECURITY.md`](SECURITY.md) হলো ওয়ার্কস্পেস পছন্দ, অনুমোদন গেট এবং এন্ডপয়েন্ট নিয়মাবলীর পিছনের থ্রেট মডেল।

### ইন্টারঅ্যাক্টিভ স্মোক টেস্ট

ইউনিট টেস্টগুলো কী চাপতে পারে না। `expect` ইনস্টল করা থাকা macOS অথবা Linux-এ, এটি একটি আসল সিউডো-টার্মিনালে তৈরি করা UI চালায়:

```bash
npm run build
work=$(mktemp -d)
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" current
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" skip
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" typed "$work/project"
```

এটি প্রমাণ করে যে `--workspace` ছাড়াই পিকারটি দেখা যায়, "use this folder" প্রম্পটে পৌঁছায়, টাইপ করা পাথটি প্রম্পট কার্ডে দেখানো হয়, `--workspace` প্রশ্নটি এড়িয়ে যায়, এবং `ctrl+c` পরিষ্কারভাবে প্রস্থান করে।

### লাইভ সেলফ-টেস্ট

ইউনিট টেস্টগুলো লজিক প্রমাণ করে; সেলফ-টেস্ট প্রমাণ করে **আপনার** সেটআপ:

```bash
npm run selftest
```

এটি সংরক্ষিত কনফিগারেশন পড়ে (কীটি লুকানো থাকে), এন্ডপয়েন্টটি পরীক্ষা করে
বিশ্বাস, মডেল ক্যাটালগ আনে, মডেলকে একটি প্রশ্ন জিজ্ঞাসা করে, এবং তারপর একটি নিষ্পত্তিযোগ্য অস্থায়ী ডিরেক্টরিতে **সম্পূর্ণ চার-এজেন্ট পাইপলাইন** চালায় — অনুমোদন গেট এবং Coder-এর প্রস্তাবিত ফাইল সহ। এটি `passed/total checks passed` প্রিন্ট করে এবং কিছু ভেঙে গেলে নন-জিরো কোড দিয়ে প্রস্থান করে।

---

## 11. চিট শিট

### 11.1 আপনি আসলে যে কাজগুলো করবেন

| আমি চাই… | এটি করুন |
| --- | --- |
| বিশ্বব্যাপী ইনস্টল করুন | `./install.sh` — npm প্যাকেজ এখনও প্রকাশিত হয়নি |
| এই রিপোজিটরি থেকে ইনস্টল করুন | `npm install && npm run setup` |
| UI শুরু করুন | `veronica` |
| Spotlight থেকে শুরু করুন (macOS) | `veronica --install-launcher` — এরপর Spotlight-এ `veronica` লিখে এন্টার চাপুন |
| API কী যোগ করুন (সহজ উপায়) | TUI-এর ভিতরে `/api` → কীটি পেস্ট করুন → মডেলটি আপনার জন্য বেছে নেওয়া হবে |
| সম্পূর্ণ সেটআপ উইজার্ড খুলুন | TUI-এর ভিতরে `/setup` |
| মডেল পরিবর্তন করুন | `/model` পিকার খোলে (অনুসন্ধান + Enter), `/model <id>` সরাসরি সেট করে, `/use <n>` n-তম মডেলটি বেছে নেয় |
| আপনার ফাইলগুলো স্পর্শ না করে প্রশ্ন জিজ্ঞাসা করুন | শুধু টাইপ করুন — Planner উত্তর দেয় এবং Coder কখনো শুরু হয় না |
| কিছু তৈরি করতে বলুন | "এই ফোল্ডারে একটি BMW ওয়েবসাইট তৈরি করুন" — সম্পূর্ণ পাইপলাইন চলে, প্রতিটি লেখার জন্য অনুমোদন চাওয়া হয় |
| পুরো জিনিসটি কাজ করে কিনা নিশ্চিত করুন | `npm run selftest` |
| শুধু কনফিগারেশন এবং সংযোগ পরীক্ষা করুন | `veronica --check` |
| অন্য প্রোভাইডারে স্যুইচ করুন | `veronica --provider anthropic --base-url https://api.anthropic.com/v1 --api-style anthropic --auth-style x-api-key --configure` |
| একটি কী সংরক্ষণ করুন | `VERONICA_API_KEY='…' veronica --provider openrouter --configure`, অথবা TUI-এর ভিতরে `/api` |
| কোন মডেলগুলো আছে দেখুন | `veronica --list-models`, অথবা TUI-তে ক্যাটালগ অনুসন্ধান করতে `/models` |
| কোন প্রোভাইডারগুলো আছে দেখুন | `veronica --list-providers`, অথবা `/providers` |
| নিজের একটি স্কিল লিখুন | `/skill new deploy` → ফাইলটি সম্পাদনা করুন → `/deploy` চালান |
| একটি স্কিল ডাউনলোড করুন | `/skill install https://example.com/skill.md` → নাম ধরে চালান |
| কিছু পরিবর্তন না করে পরিকল্পনা করুন | `/plan add a health endpoint` (অথবা `Shift+Tab` → **Plan**) |
| টুল ছাড়া প্রশ্ন জিজ্ঞাসা করুন | `/ask how does the retry work?` |
| ওয়ার্কস্পেস পর্যালোচনা করুন | `/review` |
| প্রজেক্টের টেস্টগুলো চালান | `/test` — এটি প্রথমে অনুমোদন চায় |
| ওয়ার্কস্পেস পরিদর্শন করুন | `/files`, `/read src/config.ts`, `/diff`, `/git status` |
| মডেলকে একটি ফাইল পড়ান | এজেন্টরা নিজেরাই এটি করে; Planner পরিকল্পনা করার আগে দেখে নেয় |
| চলমান পাইপলাইন বাতিল করুন | `Ctrl+C` |
| প্রস্থান করুন | `/quit`, অথবা `Ctrl+C` দুবার |

### 11.2 গুরুত্বপূর্ণ কমান্ডসমূহ

| কমান্ড | এটি কী করে |
| --- | --- |
| `npm run build` | পরিষ্কার → `tsc` → `dist/` |
| `npm test` | বিল্ড + ইউনিট স্যুটসমূহ |
| `npm run selftest` | বিল্ড + আপনার সংরক্ষিত কী এবং প্রোভাইডারের বিরুদ্ধে একটি লাইভ টেস্ট |
| `npm run typecheck` | শুধু টাইপসমূহ, কোনো emit নেই |
| `npm run setup` | বিল্ড + `npm link` → আপনার `PATH`-এ `veronica` |
| `node dist/src/index.js --check` | কনফিগারেশন + এন্ডপয়েন্ট বিশ্বাস + সংযোগ |

### 11.3 গুরুত্বপূর্ণ কোড

| ফাইল | এটি কেন গুরুত্বপূর্ণ |
| --- | --- |
| `src/agents/orchestrator.ts` | মূল অংশ। `PIPELINE` হলো ক্রম, `canTransitionTo` এটিকে শুধু সামনের দিকে যেতে দেয়, `runAgent` হলো সীমাবদ্ধ টুল লুপ, এবং `writeFile` / `runShellCommand` হলো মেশিন স্পর্শ করার একমাত্র জায়গা — দুটোই প্রথমে অনুমোদন গেটকে ডাকে। |
| `src/agents/types.ts` | `parseAgentTurn` — সহনশীল পার্সার যা মডেল আসলে কী উত্তর দেয় তা বোঝে। |
| `src/agents/prompts.ts` | প্রতিটি পর্যায়ের জন্য একটি করে সিস্টেম প্রম্পট; এখানেই প্রতিটি এজেন্টের অনুমোদিত টুলগুলো সংজ্ঞায়িত করা হয়। |
| `src/safety/paths.ts` | ওয়ার্কস্পেস সীমাবদ্ধতা এবং সংবেদনশীল ফাইল প্রত্যাখ্যান। ওয়ার্কস্পেসের বাইরে কিছুই পড়া বা লেখা যায় না। |
| `src/safety/commands.ts` | কমান্ড অনুমোদন তালিকা। যে কমান্ড এই তালিকায় নেই তা কখনো অনুমোদন প্রম্পটে পৌঁছায় না। |
| `src/safety/endpoint.ts` | এন্ডপয়েন্ট বিশ্বাস — কীটি শুধুমাত্র একটি পরিচিত হোস্টে, একটি লুপব্যাকে, বা আপনার স্বীকৃত একটি হোস্টে যায়। |
| `src/safety/env.ts` | চাইল্ড প্রসেসগুলোকে দেওয়া ছোট পরিবেশ অনুমোদন তালিকা, যাতে কীটি কখনো উত্তরাধিকারসূত্রে প্রাপ্ত না হয়। |
| `src/llm/client.ts` | টাইমআউট, ব্যাকঅফ সহ রিট্রাই, রিডাইরেক্ট প্রত্যাখ্যান এবং `/v1` ফলব্যাক। |
| `src/llm/providers.ts` | তিনটি ওয়্যার ফরম্যাট × চারটি ক্রেডেনশিয়াল স্টাইল। এটিই "যেকোনো API" কাজ করায়। |
| `src/config.ts` | প্রোভাইডার প্রিসেটসমূহ, অগ্রাধিকারের নিয়ম এবং `0600` কনফিগ ফাইল। |
| `src/ui/App.tsx` | TUI-এর একমাত্র ইনপুট মালিক; লেআউট আঁকার আগে মাপা হয়। |
| `src/ui/skills.ts` | একটি রেজিস্ট্রি যা প্যালেট, `/help` এবং ডিসপ্যাচারকে সরবরাহ করে — একটি নতুন কমান্ড এক জায়গায় যায়। |
| `src/ui/userSkills.ts` | আপনার নিজের স্কিলসমূহ: সেগুলো নিরাপদে লোড করা, তৈরি করা, ইনস্টল করা এবং সরানো। |
| `src/ui/logo.ts` | ব্লক ওয়ার্ডমার্ক এবং কমলা-থেকে-গোলাপি রঙের র‍্যাম্প। |
| `src/ui/components/Splash.tsx` | স্বাগত বক্স: মাসকট, স্ল্যাশ, বড় ওয়ার্ডমার্ক আর API/মডেল/মোড — সব আগে পরিকল্পনা করে, তারপর আঁকা হয়। |
| `src/launcher/macApp.ts` | macOS-এর Spotlight লঞ্চার: `.app` বান্ডেল লেখা আর সরানো। |
| `src/llm/modelPicker.ts` | কী পৌঁছালে আপনার জন্য মডেল বেছে নেওয়া। |
| `src/ui/components/ApprovalModal.tsx` | অনুমোদন ডায়ালগ; `approvalModalRows()` এটিকে স্ক্রিনের ভিতরে রাখে। |
| `src/tools/exec.ts` | শেল-মুক্ত এক্সিকিউশন: কমান্ডটি সরাসরি চালু করা হয়, তাই চেইনিং এবং রিডাইরেকশন বিদ্যমান নেই। |
| `src/tools/fsTools.ts` | অ্যাটমিক রাইট (অস্থায়ী ফাইল + রিনেম)। |
| `scripts/selftest.mjs` | লাইভ সেলফ-টেস্ট — এটি প্রমাণ করে যে আপনার কী, আপনার প্রোভাইডার এবং পুরো পাইপলাইন কাজ করে। |

### 11.4 কোড কখনো ভঙ্গ করে না এমন নিয়মসমূহ

1. পাইপলাইনটি **শুধু-সামনের দিকে**: Planner → Coder → Reviewer → Executor, কোনো
   পিছনের দিকে রূপান্তর নেই, এবং একটি ব্যর্থতা কারণসহ রানটি থামিয়ে দেয়।
2. **শুধুমাত্র Coder ফাইল লেখে। শুধুমাত্র Executor কমান্ড চালায়।** অন্য
   দুটি ধাপ রিড-অনলি।
3. **স্পষ্ট `y` ছাড়া কিছুই লেখা বা চালানো হয় না।** প্রত্যাখ্যাত প্রস্তাব
   রানটি ভাঙে না — এজেন্টকে জানানো হয় যে এটি প্রত্যাখ্যাত হয়েছে এবং সে চালিয়ে যায়।
4. **প্রতিটি পাথ ওয়ার্কস্পেসের ভিতরে থাকে**, এবং সংবেদনশীল ফাইল (`.env`,
   `*.pem`, `*.key`, `.ssh/`, `.aws/`) কখনো পড়া, লেখা বা দেখানো হয় না।
5. **কী কখনো লগে, চাইল্ড প্রসেসে বা স্বীকৃত নয় এমন হোস্টে পৌঁছায় না**,
   এবং এটি কখনো আপনার কাছে ফিরে প্রিন্ট করা হয় না।
6. **শুধুমাত্র একটি বিল্ড অনুরোধই Coder চালায়।** Planner তার প্রথম টার্নে
   উদ্দেশ্য নির্ধারণ করে; একটি প্রশ্ন বা শুভেচ্ছার উত্তর Planner দেয় এবং
   বাকি ধাপগুলো *এড়িয়ে যাওয়া* হিসেবে চিহ্নিত হয় — সেগুলো অন্য কোনো কিছু দ্বারা
   কখনো নীরবে এড়িয়ে যাওয়া হয় না।

### 11.5 লুপ, কোডে

অনুমোদন গেট — টুলটি চালানো নিরাপদ হওয়ার কারণ:

```ts
// src/agents/orchestrator.ts
this.emitEvent({type: 'approval', request});
const approved = await this.gate.request(request);   // the human says yes or no
this.emitEvent({type: 'approval-resolved', request, approved});
if (!approved) return 'DENIED: the user declined this change. Continue without it.';
```

রৈখিক পাইপলাইন:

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

### 11.6 যখন কিছু ভুল হয়

| লক্ষণ | সমাধান |
| --- | --- |
| "এন্ডপয়েন্টটি বিশ্বস্ত নয়" | `veronica --allow-host <host>` বা `/allowhost <host>` |
| "কোনো মডেল ক্যাটালগ নেই" | প্রোভাইডারের কোনো `/models` এন্ডপয়েন্ট নেই — `/model <id>` দিয়ে আইডি সেট করুন |
| প্রথম কলে 404 | ক্লায়েন্ট ইতিমধ্যে `/v1` দিয়ে পুনরায় চেষ্টা করে; তবুও ব্যর্থ হলে, URL টি পরীক্ষা করুন |
| 401 / 403 | ওই এন্ডপয়েন্টের জন্য ভুল কী — `/api` দিয়ে এটি প্রতিস্থাপন করুন |
| অনুমোদন ডায়ালগটি দৃশ্যমান নয় | টার্মিনালের আকার পরিবর্তন করুন: লেআউটটি অনুমান করা হয় না, মাপা হয় |
| মডেলটি লুপ করছে বলে মনে হয় | প্রতিটি ধাপের একটি টার্ন বাজেট আছে; ধাপটি থামে এবং যা পেয়েছে তা রিপোর্ট করে |
| একটি কমান্ড প্রত্যাখ্যাত হয় | এটি অনুমোদিত তালিকায় নেই — এটি নিজে চালান |
| একটি ফাইল প্রত্যাখ্যাত হয় | এটি ওয়ার্কস্পেসের বাইরে অথবা এটি একটি সংবেদনশীল ফাইল |

---

<p align="center">
  <b>By AV Ecosystem</b>
</p>

<hr>

## লাইসেন্স

MIT — see [LICENSE](LICENSE).

## উদ্ধৃতি

```bibtex
@software{veronica_code,
  title  = {Veronica Code: a terminal AI coding agent with a linear four-agent pipeline},
  author = {{AV Ecosystem}},
  year   = {2026},
  url    = {https://github.com/Avecosystem/VERONICA-CODE}
}
```

## যোগাযোগ

- রিপোজিটরি: <https://github.com/Avecosystem/VERONICA-CODE>
- ইস্যু: <https://github.com/Avecosystem/VERONICA-CODE/issues>
