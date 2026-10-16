# Parapaper

[English](../README.md) | [繁體中文](README_zh-TW.md) | 简体中文 | [日本語](README_ja.md) | [한국어](README_ko.md)

**网站：**[parapaper.app](https://parapaper.app) · **联系邮箱：**[founder@parapaper.app](mailto:founder@parapaper.app)

一款可在本地运行的网页应用，支持同步阅读学术论文及其翻译。 上传 PDF 文件即可获得交互式并排阅读器——点击段落即可查看其翻译，将鼠标悬停在单词上查看释义，对原文进行标注——此外还可下载 **双语** 和 **纯译文** 版本的 PDF 文件，其中版式、公式和图表均得以保留。

翻译由 [pdf2zh (PDFMathTranslate)](https://github.com/Byaidu/PDFMathTranslate) 完成；本项目是在其基础上构建的本地 FastAPI + React 前端。

---

## 快速入门

您需要一个 **DeepL API 密钥**（[免费获取](https://www.deepl.com/pro-api)——密钥以 `:fx` 结尾）。其他需要准备的东西，取决于您从哪里获取 Parapaper。

### 从发行压缩包安装

发行压缩包已附带构建好的界面，因此**无需预先安装任何东西**——不需要 Python，也不需要 Node.js。

1. 从 [Releases 页面](https://github.com/LittleBlack0001/parapaper/releases)下载 `parapaper-v<版本>.zip`（例如 `parapaper-v0.1.0.zip`）并解压。
2. **Windows**——双击 `start.bat`。**macOS / Linux**——运行 `./start.sh`。

### 从 GitHub 源代码安装

从 GitHub 克隆（clone）下来的源代码不包含构建好的界面。请先安装 **[Node.js](https://nodejs.org) 20 及以上**：它只用于构建一次界面，而界面使用的构建工具（pdf.js、Tailwind CSS）需要 Node.js 20。

```bash
git clone https://github.com/LittleBlack0001/parapaper.git
cd parapaper
./start.sh          # Windows: start.bat
```

### 首次运行会做什么

`start.bat` / `start.sh` 会在缺少 [uv](https://docs.astral.sh/uv/) 时自动安装（无需管理员权限），并用它下载 **Python 3.12** 及依赖项，因此您无需事先安装 Python。从源代码安装时，它们还会构建界面。首次运行需要几分钟，并且需要网络连接；此后几秒内即可启动。然后打开 **http://localhost:8000**（`start.bat` 会自动打开），将 DeepL 密钥粘贴到设置界面中。

如果想使用您自己安装的 Python，版本必须是 **3.10、3.11 或 3.12**：pdf2zh 1.9 至少需要 3.10，且无法在 3.13 及以上版本运行。

### paper.exe（Windows）

`paper.exe` 以启动器的形式完成相同的设置，但有三点不同：它会优先使用电脑上已有的 Python 3.10–3.12，找不到才下载；服务器就绪后会自动打开浏览器；**如果 8000 端口已被占用，会自动改用其他端口**并告诉您是哪一个。本仓库不包含它——二进制文件是唯一无法让人审查的东西。请用 `python build-exe.py` 自行构建，或从 Releases 页面获取。从源代码运行时，同样需要 Node.js 20 及以上。

> 如果您更愿意手动完成所有设置，请参阅下方的[设置](../README.md#setup)。
> 此外还有 [Docker 选项](../README.md#running-with-docker)（尚未实测）。

## 构建启动器和图标

这两项均为可选内容——即使不包含它们，软件也能直接从源代码运行。

```bash
python frontend/scripts/make-icons.py   # icon.svg -> PNGs + icon.ico
pip install pyinstaller
python build-exe.py                     # -> paper.exe (~7.6 MB)
```

`paper.exe` 仅包含`launcher.py`，该文件仅使用标准库且全文可读。这并非应用程序的固定版本：若捆绑PyMuPDF和onnxruntime，文件大小将达数百兆字节，且会因其中包含的原生库而导致运行异常。因此，启动器会直接配置并启动实际应用程序。

分发前需知两点：PyInstaller生成的二进制文件常被杀毒软件误报，且未签名的二进制文件在首次运行时会触发SmartScreen警告。对于未签名的开源工具而言，这两种情况均属正常，且均非代码层面可解决的问题。

## 要求

仅在手动配置时需要参考。`start.bat` / `start.sh` 会自动下载 Python；Node.js 需要自行安装，使用发行压缩包时除外。

| 项目 | 版本 | 备注 |
|---|---|---|
| Python | 3.10 – 3.12 | pdf2zh 1.9.11 需要 3.10 及以上，且不支持 3.13 及以上版本 |
| Node.js | 20 及以上 | 用于构建用户界面；使用发行压缩包时不需要 |
| DeepL API 密钥 | — | 免费套餐显示每月限额为 1,000,000 个字符 |

**首次翻译会下载一个版式检测模型**（DocLayout-YOLO，约50MB）。该过程运行较慢；后续运行则不会。

## 安装

### 1. 后端

```bash
cd backend
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

### 2. 添加您的 DeepL 密钥

**该应用在首次运行时会提示此操作**——启动应用（从第 3 步开始），设置界面将引导您获取密钥并为您保存。密钥在存储前会通过 DeepL 进行验证，因此拼写错误会立即被检测出来。

若要手动设置：

```bash
cd backend
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
```

打开 `.env` 并设置您的密钥：

```
DEEPL_API_KEY=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx
```

请在 [deepl.com/pro-api](https://www.deepl.com/pro-api) 获取一个。免费套餐的密钥以 `:fx` 结尾——pdf2zh 会自动检测这一点，并为您重定向至 `api-free.deepl.com`。

`.env` 已被加入 `.gitignore`。**切勿提交真实密钥。**

设置界面仅接受来自运行该应用程序的机器发出的请求：此处不涉及登录，因此任何会写入凭据的端点都不得通过网络访问。如果您为他人托管此服务，请自行在 `.env` 中设置密钥。

### 2a. 改用 Claude（Anthropic）翻译

上传界面有**翻译引擎**选项。选择 **Claude** 后会出现 Anthropic API 密钥输入框。这个密钥：

- 默认**只保存在该浏览器标签页中**（`sessionStorage`），关闭标签页即清除。勾选**将密钥保存在此设备上**会改为保存到 `localStorage`——未加密，任何能使用该浏览器配置文件的人都可能读取；共用设备请不要勾选
- 每次翻译时发送到你自己的服务器，仅用于该次请求，**不会写入磁盘，也不会记录到日志中**
- 每次上传单独提供，因此共用同一台电脑的不同用户可以各用自己的密钥

选择 Claude 但没有可用的密钥（输入框为空，`.env` 中也没有）时，PDF 在发送前就会被拦下，并突出显示密钥输入框。

请到 [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) 获取密钥，密钥以 `sk-ant-` 开头。

**服务器端备用**——如果想统一设置一个共用密钥：

```bash
# backend/.env
ANTHROPIC_API_KEY=sk-ant-api03-…
CLAUDE_MODEL=claude-haiku-5-5    # default; any Anthropic model id works
ENGINE=claude                    # default for API calls that name no engine
```

编辑 `.env` 后请重启 uvicorn。浏览器提供的密钥始终优先于服务器端的密钥，用户随时可以覆盖默认值。

**Claude 比 DeepL 多做的事：**

- 从文档前约 12 000 个字符中提取术语表（最多 30 组原文→译文）和简短摘要，两者都会放入系统提示，让每个段落都能利用整篇文档的上下文。提取结果按文件哈希缓存，同一篇论文再次上传（例如换一种语言）不会重复调用 API。
- 对系统提示使用 Anthropic 提示缓存（`cache_control: {"type": "ephemeral"}`）。同一文档的所有段落共享这段缓存前缀，长论文的延迟和费用都会降低。
- 遇到 429 / 529 响应时以指数退避重试（最多 6 次，全局最多同时 3 个请求）。

**模型选择**——默认 `claude-haiku-5-5`：快速且便宜，适合大量翻译。想要更高质量可改用 `claude-sonnet-4-6` 等模型，费用也更高。

**公式与引用保留**——系统提示要求 Claude 原样保留 `{{v0}}`、`{{v1}}`… 占位符和 `[1]`、`[2]`… 引用标记，测试中有专门的测试项（`test_placeholder_preservation`）。

### 3. 前端

```bash
cd frontend
npm install
```

## 运行

两个终端。

**终端 1 — 后端** (http://localhost:8000)：

```bash
cd backend
.venv\Scripts\Activate.ps1     # or: source .venv/bin/activate
uvicorn app.main:app --reload
```

**终端 2 — 前端** (http://localhost:5173)：

```bash
cd frontend
npm run dev
```

打开 **http://localhost:5173** 并将 PDF 文件拖放到页面上。

请检查后端是否运行正常且能识别您的密钥：

```bash
curl http://localhost:8000/api/health
# {"status":"ok","engine":"deepl","target":"zh-TW","deeplConfigured":true,...}
```

## 使用 Docker 运行

> **尚未实测。** Dockerfile 和 `docker-compose.yml` 已经过审阅，但从未在安装了 Docker 的机器上构建或运行过。如果无法运行，请提交 issue。

**大多数用户应改用 `start.bat` / `start.sh`** —— 该方式无需管理员权限、无需重启，也无需下载 2GB 的文件，且能达到相同效果。本节内容面向已运行 Docker 并希望将该应用部署在容器中的用户。

```bash
cp backend/.env.example backend/.env    # then put your key(s) in it
docker compose up -d
```

打开 **http://localhost:8000**. 一个容器同时承载 API 和预编译的前端，因此仅有一个端口，且无需反向代理。

与手动安装相比，有两点不同：

- **密钥来自环境变量**，而非首次运行时的界面。手动输入的密钥
  如果将配置信息写入浏览器，该信息将存储在图像文件中，并在下次重建时丢失，因此设置界面会显示 `.env` 这一路径。
- **翻译后的论文存储在名为“volume”的文件夹中**（`papers`），而非
  `backend/storage`。正是通过该命令，您才能在不向 DeepL 再次支付费用（针对同一批文档）的情况下重建镜像。`docker compose down -v` 则会删除这些文件。

## 工作原理

这里有**两个处理流程**，因为它们对同一份PDF文件的需求不同。

```
Browser (Vite/React, :5173)
   │  drag-drop PDF → POST /api/translate  → { jobId }
   │  poll GET /api/jobs/{jobId}           → { status, progress, stage }
   ▼
FastAPI (:8000)              ← DeepL key lives here, never sent to the browser
   │
   ├─ 1. pdf2zh  → {name}-mono.pdf + {name}-dual.pdf      (the downloads)
   │
   └─ 2. reader  → PyMuPDF pulls paragraphs + bounding boxes from the
                   ORIGINAL pdf, DeepL translates each one, and the
                   paragraph → translation mapping is kept
   ▼
Reader: pdf.js renders the original (left) · HTML translations (right)
        click either side → both highlight
```

**为何需要第二个处理流程。** pdf2zh 采用 PDF 输入/PDF 输出的模式：其生成的 `dual.pdf` 文件是经过扁平化的文档，在此过程中，英文段落与其中文对应段落之间的关联会被丢弃。 交互式阅读器恰恰需要这种关联，因此该关联被独立重建。pdf2zh 仍会生成两个可下载的 PDF 文件——这一部分保持不变。

**成本**：每篇论文需翻译两次（一次由 pdf2zh 处理，一次供读者阅读），因此使用的 DeepL 字符量大约是常规情况的两倍。考虑到免费套餐每月 1,000,000 个字符的配额，这通常不成问题；一篇完整的论文约需 40k 字符。

**对齐单位为段落，而非句子。** DeepL 经常会合并或拆分句子，因此无法从其输出结果中可靠地恢复句子级别的对齐关系。段落对齐则完全精确：输入一个段落，输出对应的一个段落翻译。

上传文件和输出文件均采用`backend/storage/`格式编写（该文件已被添加到git忽略列表中）。

### API

| 端点 | 用途 |
|---|---|
| `POST /api/translate` | 多部分 `file`（另可附 `source`、`target`、`engine`、`anthropic_key`）→ `{ jobId, reused }` |
| `GET /api/jobs/{jobId}` | `{ status, progress, stage, files }` |
| `GET /api/jobs/{jobId}/blocks` | 阅读器数据：页面 → 段落，使用 `bbox`、`source`、`target`、`words` |
| `GET/PUT /api/jobs/{jobId}/annotations` | 两个窗格均采用手绘笔触 |
| `POST /api/jobs/{jobId}/word` | `{ word, context }` → 上下文相关术语表 |
| `GET /api/jobs/{jobId}/thumb` | 原文首页（PNG格式，已缓存） |
| `PATCH /api/jobs/{jobId}` | `{ title }` → 重命名 |
| `DELETE /api/jobs/{jobId}` | 删除一篇论文及其所有文件 |
| `POST /api/jobs/{jobId}/cancel` | 真正终止正在运行的任务 |
| `POST /api/detect` | 在翻译前推测上传文件的语言 |
| `GET /api/storage` | 磁盘使用情况，包括不可见的残留文件 |
| `POST /api/storage/purge` | 删除这些残留文件 |
| `GET /api/library` | 已翻译的论文 |
| `GET /api/files/{jobId}/{mono\|dual\|source\|annotated}` | 生成的PDF文件、原始上传文件，或带有您手写标注的原始文件 |
| `GET /api/health` | 配置 + 密钥状态 |

## 没有任何内容会被重复翻译

每次上传都会进行哈希计算（sha256）。如果相同的字节数据已被翻译成相同的目标语言，则会复用已完成的工作，且**完全不会调用 DeepL**——已验证：重复上传的字符数为 0。 已完成任务将写入`backend/storage/<id>/`目录，文件名为`job.json`（元数据）、`blocks.json`（阅读数据）和`annotations.json`（您的评分），并在启动时重新加载，因此重启后仍可保留。历史论文会显示在下拉屏幕中；打开一篇是免费的。

仅保存*已完成*的任务——失败的运行不会留下任何可复用的内容，其目录会被删除，而非保留在磁盘上。

另外三项保护措施，每项都是在评估损失后添加的：

- **“取消”确实会真正取消操作。**以前它只会重置屏幕：工作线程仍会继续
  翻译过程中一直被扣费。 现在大约三秒钟就会停止（实测：取消后25个字符处，而原本还有八页未处理）。pdf2zh通过`asyncio.CancelledError`信号来指示此状态，该信号**并非**源自`Exception`——普通的`except Exception`未能检测到该信号，导致任务永远卡在“running”状态，因此任务调度器会捕获`BaseException`。
- **速率限制会进行重试**，采用指数退避算法（2 秒 → 32 秒）。DeepL 的免费版
  该服务会随时拒绝请求。当其永久拒绝时，已付费的段落将予以保留，其余部分则显示为未翻译状态并附带警告——此前，一次拒绝会导致整个部分购买的翻译内容被废弃。
- **首先检查文档的语言。** 一篇中文论文，其中包含英语内容 →
  选中的中文内容将按全额计费且保持原样返回；检测成本约为每篇论文四万字符中的250个字符。该功能仅发出警告而非阻止，因为检测可能会误读混合字符集的论文。
- **“cache”一词在重启后依然存在。**其键曾使用Python的`hash()`函数，该函数的
  该段落会随每个进程随机生成，因此每次重启都会导致整个缓存不可用，每个术语解释都需要重新获取——669条存储条目仅覆盖了259个不同单词，其中“and”一词重复了二十次。 现在，键值采用 SHA-1 摘要；修复后经测试，重启后的重复查询耗时为 0 个字符。加载时，旧格式的条目会被丢弃。

该库将每篇论文以卡片形式展示，卡片上带有原文首页的缩略图（由 PyMuPDF 渲染并缓存为 `thumb.png`，因此卡片网格的显示并不意味着要在浏览器中解析每个 PDF 文件）。 每张卡片在真实文件名上方显示可编辑的标题——重命名绝不能掩盖其实际文件身份——此外还包含一个用于重命名或删除的⋮菜单、关键词搜索功能，以及按字母顺序（A–Z）和日期排序的功能。

`job.json` 将文件名和语言标识符存储在**不同的**键下（`source_file` 与 `source_lang`）。它们曾因 `source` 发生冲突：字典中同时存在这两个条目，后添加的条目优先，导致源语言从磁盘读取时显示为 `paper.pdf` —— 因此 `find_reusable()` 始终无法与已恢复的任务匹配，每次重新上传都会被重复计费。 旧文件仍会被读取，其语言 ID 会进行规范化处理（例如 `zh-TW` → `zh-hant`），以便旧任务能与新任务匹配。

## 语言

每次上传时选择源语言和目标语言。该菜单位于 `backend/app/languages.py`，并通过 `/api/languages` 提供服务，因此 DeepL 代码中的特殊处理仅需定义一次：

- `EN` 是一个有效的**源**，但不是有效的**目标**（必须是 `EN-US` / `EN-GB`）。
- `PT` 同理——目标必须是 `PT-BR` / `PT-PT`。
- **目标语言为“`ZH`”即表示“简体中文”。**“传统”的写法是“`ZH-HANT`”。
- `ZH` 是唯一的中文*源*代码；它不区分脚本类型。

所提供的16种语言是从对DeepL全部106种目标语言在术语密集型学术文章上的往返测试中筛选出来的：这些语言在翻译中保留了术语，且均为从左到右书写，这正是pdf2zh的版式重建功能所能处理的。 从右向左书写的语言（如阿拉伯语、希伯来语）虽然翻译效果良好，但未被纳入选项，因为PDF输出结果不够稳定。

**仍在翻译中**的论文文件上传后会加入当前翻译任务，而非启动新的任务——双击或打开第二个标签页曾导致需向DeepL为相同工作支付两次费用（经测算：662个字符，而非约1,320个字符）。

**输入和输出均为同一语言时不产生费用。**例如，选择“英语 → 英语”时，系统会跳过 pdf2zh 和 DeepL：系统仅提取段落并排版文档（已验证：计费 0 个字符，耗时约 1 秒）。在此模式下，翻译下载功能会被隐藏，因为不存在翻译过程。

## 界面语言

该应用程序的用户界面支持全部 16 种语言，默认遵循 `navigator.language` 的规则（美国浏览器显示英语，日本浏览器显示日语），但可在页眉处手动覆盖语言设置，且该设置将持续生效。`zh-TW` / `zh-Hant-HK` 对应繁体中文，`zh-CN` / `zh-SG` 对应简体中文；未支持的语言将回退为英语。

`src/i18n/locales/en.json` 是权威来源。其余15项均为生成内容：

```bash
cd frontend
node scripts/gen-locales.mjs           # fill in missing keys only
node scripts/gen-locales.mjs --force   # retranslate everything
```

该脚本从 `backend/.env` 读取 DeepL 密钥，将每条附有使用说明的字符串（来自 `notes.json`）作为 DeepL `context`（不计费）发送，以确保短标签不会被盲目翻译，并通过 `ignore_tags` 保护 `{placeholders}`。输出已预先处理，因此 **构建应用时无需密钥且不会进行任何网络调用**。

它在返回时还会解除XML实体的转义。`tag_handling: 'xml'` 会让 DeepL 对“&”符号进行转义，而这些字符串会被渲染为纯文本——在添加此功能之前，德语标语一直显示为“Drag &amp;amp; Drop”。

React 外部的代码（API 客户端）通过 `translate()` 进行翻译，该链接指向 `src/i18n`，服务提供商会将其保持指向当前活动的语言环境。如果没有这一设置，新用户最有可能看到的提示信息——“后端未运行”——在其他方面已本地化的应用中仍会保持英文显示。

**除非使用`--force`，否则现有值绝不会被覆盖**——手动更正的内容在重新生成后仍会保留。这些更正必不可少：用户界面微文案的机器翻译并不可靠，且生成的文件中确实存在错误（例如“`Pen`”被译为“鋼筆”，实为*fountain pen*；“`Original`”被译为“原始”，实为形容词）。 zh-hant 版本的目录已通过人工更正；其余 14 个版本均为机器生成，可能包含类似错误——欢迎提供更正建议。

相对时间戳**特意**未包含在目录中。它们使用 `Intl.RelativeTimeFormat`，因为翻译“{n} 分钟前”会导致输出错误（德语版本中数字会被重复显示两次）。

## 阅读器功能

- **段落超链接** — 点击任一侧；对应部分将高亮显示，并
  滚动进入视野。
- **单词悬停** — 将鼠标悬停在英语单词上时，会利用其所在段落的内容显示该单词的释义
  DeepL `context`，因此“the matrix leaves cells anchored”中的 `leaves` 被翻译为“使”，而非“葉子”。DeepL 不对上下文字符收费（已验证：145个字符的上下文仅消耗6个字符——即“the word only”一词），且每次查询结果都会缓存至 `storage/word-cache.json`，因此重复查询无需额外费用。 翻译面板会同步显示：当术语原样出现时，匹配的段落会高亮显示，且术语释义会在段落内标注。由于无法依赖单词级对齐——DeepL返回的是段落，而非单词映射——因此，对于措辞改写的句子，系统会显示未加内部标记的段落，而非进行猜测。
- **撤销/重做** — 工具栏按钮及 Ctrl+Z / Ctrl+Shift+Z，支持最多 50 步操作。
- **自定义调色板** — 按`+`可打开操作系统颜色选择器；按编辑键会在每个选项上显示一个×
  点击色块将其删除。该调色板位于“`localStorage`”（属于首选项，而非作业的一部分），且其颜色数量永远无法清空至零。
- **标注** — 笔 / 荧光笔 / 橡皮擦，自动保存。**在
  仅限原文。** 译文采用重新排版后的HTML格式，而手写墨迹标记采用固定坐标，因此任何导致文本重新换行的操作都会使标记错位：经测量，调整分隔框大小时，段落位置会发生数万像素的位移。 该处的墨迹也无法导出，因为流动的面板没有可将其“刻录”进去的页面。正确标注翻译内容意味着将其锚定到文本上（选择并高亮显示单词），这样才能在文本重排时保持不变；在实现这一功能之前，该面板将保持只读状态，而非提供会悄然移位的标注。 笔画以**PDF点**为单位存储，因此无论缩放比例如何都能保持原位，并可作为规范的墨迹注释写入真正的PDF文件（`下載原文+標註`）。保存操作设有防抖机制，仅在您退出阅读器或关闭标签页时才会执行刷新——仅防抖机制就已丢弃了在导航离开前最后600毫秒内绘制的笔画。
- **可调整大小的分屏** — 拖动窗格之间的分隔线（双击以
  recentre）；该比例会在不同论文间被保留。
- **浅色与深色** — **外观**可跟随设备，或固定为浅色或深色。PDF 页面本身在两种模式下都保持白色，标注颜色不会走样。
- **离线阅读** — 在阅读器中点击**下载以供离线阅读**，论文就会保存到浏览器中。服务器关闭时仍能打开，查过的单词仍会显示释义，新画的标注会先保存在设备上，待服务器恢复后再同步。通过浏览器的安装按钮可以把此应用作为独立窗口打开。这两项都需要安全页面——`http://localhost` 可以；普通 HTTP 的局域网地址不行。

## 注意事项与限制

- **数字文本格式的PDF效果最佳。**pdf2zh对扫描文档的OCR识别效果较差。
- `dual.pdf` 这是一个保持版式的双语PDF文件——它*不是*交互式的
  基于句子的阅读器（这是后续阶段的功能）。
- 正在处理的任务仍保存在内存中：在翻译过程中重启会导致该次处理结果丢失
  （已完成的部分仍保留——参见上文）。
- 由程序崩溃或元数据版本较早的版本所遗留的目录会在
  下拉屏幕提供“一键清理”功能，因为库本身无法显示或删除这些文件。
- **论文绝不会被自动截断** — 每篇大约4MB，因此一百篇
  论文文件大小约为400MB。超过50MB后，下拉菜单会显示累计大小；请通过⋮菜单删除已处理完毕的论文。
- CORS 列出了 API 使用的所有动词。它曾经只允许 GET 和 POST，因此一个
  浏览器直接与后端通信——除 Vite 开发代理以外的任何方式，包括静态托管的内置 `dist/`——在预检阶段因重命名、删除和保存标记操作均被拒绝，并返回 400 错误。
- **阅读器的内存由窗口大小决定，而非文档大小。** 页面画布
  仅在视口附近进行绘制。实测数据：一篇16页的论文，绘制前占用63.9MB画布空间，绘制后约为1MB，且该数值不再随页数增加而增长。
- **JSON 响应采用 gzip 压缩，而 PDF 和缩略图则不进行压缩。** 读者
  有效载荷为重复性文本，压缩效果良好——一篇16页的论文从275KB压缩至73KB。 PDF文件本身已经过压缩，而对其进行gzip压缩虽然能减小14%的体积，但服务时间却增加了4.4倍（从21毫秒增至92毫秒），因此这些方案被排除在外。
- 阅读界面中约77%的区域为按词划分的框，仅用于悬停时显示词义注释。
  Gzip压缩后文件大小不到75KB，因此将其拆分出来并不值得增加额外的请求。
- **要求使用繁体中文，格式为 `zh-Hant`。** `.env` 中的 `TARGET=zh-TW` 是
  已通过 DeepL 的 `zh-Hant` 转换为 `app/translate.py`。请勿将其“简化”为仅 `zh` —— pdf2zh 会将 `zh` 映射为 `zh-Hans`，这样会悄无声息地生成**简体**中文。
- 从已翻译的PDF文件中复制文本可能会导致
  [CJK兼容表意文字](https://en.wikipedia.org/wiki/CJK_Compatibility_Ideographs) 中的部分字符（`力` 提取的代码为 U+F98A 而非 U+529B）。页面显示正常；仅文本提取和搜索功能受到影响。此问题源于上游嵌入的 Source Han 字体。若需对输出结果进行后处理，请使用 `unicodedata.normalize("NFKC", text)` 进行规范化处理。

## 故障排除

| 症状 | 解决方法 |
|---|---|
| `deeplConfigured: false` | `backend/.env` 中缺少 `DEEPL_API_KEY`；编辑后请重启 uvicorn |
| `403` / DeepL 出现的授权错误 | 密钥错误，或使用免费密钥（`:fx`）访问 Pro 端点 |
| “Claude 拒绝了该 API 密钥” | 密钥必须以 `sk-ant-` 开头；请检查翻译引擎输入框或 `.env` 中的密钥 |
| "Claude account has insufficient credits" | 到 [console.anthropic.com](https://console.anthropic.com/) 充值 |
| "Claude is currently overloaded" | 已重试 6 次仍返回 529；请几分钟后再试 |
| 首次运行时卡在“分析版式”界面 | 系统正在加载 DocLayout-YOLO 模型；请等待其完成 |
| 前端显示“无法连接后端” | uvicorn 未在 8000 端口上运行 |
| `pip install` 在 Python 3.13 及以上或 3.9 及以下无法运行 | 请使用 Python 3.10、3.11 或 3.12 |
| `ImportError: cannot import name 'TextTranslateRequest'` | 您安装的 `pdf2zh` 未指定版本号。pdf2zh 会在导入时从腾讯 SDK 中加载该组件；3.1.129 版本已移除此功能。请通过 `pip install -r requirements.txt` 安装，该版本会指定 `tencentcloud-sdk-python-tmt==3.1.121`。 |
| 阅读器的左侧窗格显示为空白页面 | pdf.js 无法加载其字体数据。请重新运行 `npm install`（或 `node scripts/copy-pdfjs-assets.mjs`）以填充 `frontend/public/pdfjs/`。若未设置 `standard_fonts/`，未嵌入 base-14 字体的 PDF 文件在渲染时将完全无法显示文本。 |
| 输出PDF为简体中文，而非繁体中文 | `TARGET` 必须映射到 `zh-Hant` —— 参见上文注释 |

---

## 许可协议

**AGPL-3.0-or-later。** 参见 [许可协议](LICENSE)。

该项目依赖于 AGPL-3.0 组件，因此其本身必须遵循 AGPL-3.0 许可协议：

| 依赖项 | 许可协议 | 上游项目 |
|---|---|---|
| [pdf2zh / PDFMathTranslate](https://github.com/Byaidu/PDFMathTranslate) | AGPL-3.0 | © Byaidu 及贡献者 |
| [PyMuPDF](https://github.com/pymupdf/PyMuPDF)（MuPDF 绑定） | AGPL-3.0 | © Artifex Software, Inc. |
| [DocLayout-YOLO](https://github.com/opendatalab/DocLayout-YOLO) | AGPL-3.0 | © OpenDataLab |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`, 阅读器) | Apache-2.0 | © Mozilla Foundation |

Apache-2.0 与 AGPL-3.0 具有单向兼容性，因此捆绑 pdf.js 是允许的；组合后的作品仍遵循 AGPL-3.0 许可。

保留上游的版权和许可声明。对 pdf2zh 或 PyMuPDF 进行的任何修改也必须在 AGPL 许可下发布。

**AGPL 第13条（网络使用）。** 如果您将本软件部署在他人可通过网络使用的环境中，则必须向这些用户提供完整的对应源代码。应用程序页脚中设有“源代码”链接正是出于此原因——**如果您部署的是修改版，请将其链接指向您自己的分支 URL。**

PyMuPDF 采用双许可模式，可从 Artifex 购买商业许可证；但 pdf2zh 采用社区 AGPL 许可，不提供商业选项——因此基于 pdf2zh 进行开发时，必须采用 AGPL 许可。若不替换这两个组件，则无法将本项目构建为闭源或专有 SaaS 版本。

## 免责声明

您有责任确保自己拥有上传任何文档的翻译权，并遵守您所配置的翻译引擎（DeepL）的服务条款。学术文本的机器翻译可能包含错误——在依赖翻译结果之前，请务必检查输出内容。
