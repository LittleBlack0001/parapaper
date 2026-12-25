# Parapaper

[English](../README.md) | 繁體中文 | [简体中文](README_zh-CN.md) | [日本語](README_ja.md) | [한국어](README_ko.md)

**網站：**[parapaper.app](https://parapaper.app) · **聯絡信箱：**[founder@parapaper.app](mailto:founder@parapaper.app)

一款可同步閱讀學術論文及其翻譯的本地化網頁應用程式。 上傳 PDF 檔案即可獲得互動式並排閱讀器——點擊段落即可顯示其對應譯文，將游標懸停於單字上即可查看其釋義，並可在原文上進行標註——此外還可下載 **雙語版** 及 **純譯文版** PDF 檔案，且版面配置、公式與圖表均完整保留。

翻譯工作由 [pdf2zh (PDFMathTranslate)](https://github.com/Byaidu/PDFMathTranslate) 負責；本專案是圍繞該工具所建構的 FastAPI 後端搭配 React 前端。

---

## 快速入門

您需要一個 **DeepL API 金鑰**（[免費取得](https://www.deepl.com/pro-api)——金鑰以 `:fx` 結尾）。其他需要準備的東西，取決於您從哪裡取得 Parapaper。

### 從發行壓縮檔安裝

發行壓縮檔已附上建置好的介面，因此**不需要預先安裝任何東西**——不需要 Python，也不需要 Node.js。

1. 從 [Releases 頁面](https://github.com/LittleBlack0001/parapaper/releases)下載 `parapaper-v<版本>.zip`（例如 `parapaper-v0.1.0.zip`）並解壓縮。
2. **Windows**——雙擊 `start.bat`。**macOS / Linux**——執行 `./start.sh`。

### 從 GitHub 原始碼安裝

從 GitHub 複製（clone）下來的原始碼不含建置好的介面。請先安裝 **[Node.js](https://nodejs.org) 20 以上**：它只用來建置一次介面，而介面使用的建置工具（pdf.js、Tailwind CSS）需要 Node.js 20。

```bash
git clone https://github.com/LittleBlack0001/parapaper.git
cd parapaper
./start.sh          # Windows: start.bat
```

### 第一次執行會做什麼

`start.bat` / `start.sh` 會在缺少 [uv](https://docs.astral.sh/uv/) 時自動安裝（不需管理員權限），並用它下載 **Python 3.12** 與相依套件，所以您不必事先安裝 Python。從原始碼安裝時，它們也會建置介面。第一次執行需要幾分鐘，且需要網路連線；之後幾秒內就能啟動。接著開啟 **http://localhost:8000**（`start.bat` 會自動開啟），把 DeepL 金鑰貼到設定畫面中。

若想使用您自行安裝的 Python，版本必須是 **3.10、3.11 或 3.12**：pdf2zh 1.9 至少需要 3.10，且無法在 3.13 以上執行。

### paper.exe（Windows）

`paper.exe` 以啟動程式完成相同的設定，但有三點不同：它會先使用電腦上已有的 Python 3.10–3.12，找不到才下載；伺服器準備好後會自動開啟瀏覽器；**若 8000 埠已被佔用，會自動改用其他埠**並告訴您是哪一個。本儲存庫不包含它——二進位檔是唯一無法讓人審閱的東西。請用 `python build-exe.py` 自行建置，或從 Releases 頁面取得。從原始碼執行時，同樣需要 Node.js 20 以上。

> 若您希望手動完成所有設定，請參閱下方的 [設定](../README.md#setup)。
> 此外，亦提供 [Docker 選項](../README.md#running-with-docker)（尚未實測）。

## 在平板上閱讀

翻譯在電腦上進行，平板只負責顯示，不需要在平板上安裝任何東西。

1. 在電腦首頁展開「**在平板上閱讀**」，按「**允許平板連線**」。隨時都可以按，不需要重新啟動程式。
2. 如果 Windows 防火牆詢問 Python，請允許。
3. 頁面會顯示一個網址，例如 `http://192.168.1.20:8000`。每個人的網址都不同。
4. 平板連上**同一個 Wi‑Fi**，用瀏覽器打開這個網址。

> **本程式沒有密碼。** 開放期間，同一個 Wi‑Fi 上的任何人都能開啟程式、閱讀你的論文，並用掉你的翻譯額度。請在家中使用，不要在咖啡廳、學校或飯店的 Wi‑Fi 使用。預設是關閉的；按「**停止開放**」或關閉程式後，就會停止。

平板連不上時，請檢查：

- **防火牆擋住了 Python**：Windows 安全性 → 防火牆與網路保護 → 允許應用程式通過防火牆，勾選 Python 的「**私人**」。
- **Windows 把家裡的 Wi‑Fi 當成公用網路**：設定 → 網路和網際網路 → Wi‑Fi → 該網路的屬性，改成「**私人**」。
- **平板連到別的網路**，例如訪客 Wi‑Fi 或行動網路。
- **網址變了**：回電腦首頁再看一次。

**想在任何網路都能用**：在兩台裝置安裝 [Tailscale](https://tailscale.com) 並登入同一個帳號，再於電腦執行一次：

```bash
tailscale serve --bg --https=8443 http://127.0.0.1:8000
```

首頁就會顯示一個固定不變的 `https://` 網址，只有你自己的裝置連得到，也能加到主畫面離線閱讀。不按「允許平板連線」也能用。關閉方式：`tailscale serve --https=8443 off`。請勿使用 `tailscale funnel`，那會把程式公開到整個網際網路。

## 建立啟動程式與圖示

這兩項皆為選用項目——即使不使用它們，程式也能直接從原始碼執行。

```bash
python frontend/scripts/make-icons.py   # icon.svg -> PNGs + icon.ico
pip install pyinstaller
python build-exe.py                     # -> paper.exe (~7.6 MB)
```

`paper.exe` 僅包含 ``launcher.py``，該檔案完全採用標準函式庫（stdlib）且內容完整可讀。這並非應用程式的凍結版本：若捆綁 `PyMuPDF` 和 `onnxruntime`，檔案大小將達數百兆位元組，且會因其中包含的原生函式庫而導致運作失效。因此，啟動程式會直接設定並啟動實際的應用程式。

在分發前需注意兩點：PyInstaller 二進位檔常被防毒軟體誤判為惡意軟體，且未簽名的版本在首次執行時會顯示 SmartScreen 警告。這兩種情況對於未簽名的開源工具而言均屬正常，且皆非程式碼所能修正的問題。

## 需求

手動設定時才需要參考。`start.bat` / `start.sh` 會自動下載 Python；Node.js 則需自行安裝，使用發行壓縮檔時除外。

| 項目 | 版本 | 備註 |
|---|---|---|
| Python | 3.10 – 3.12 | pdf2zh 1.9.11 需要 3.10 以上，且不支援 3.13 及以上版本 |
| Node.js | 20 以上 | 用於建置使用者介面；使用發行壓縮檔時不需要 |
| DeepL API 金鑰 | — | 免費方案顯示每月 1,000,000 字元的限制 |

**首次翻譯會下載一個版面配置偵測模型**（DocLayout-YOLO，約 50MB）。該次執行速度較慢；後續執行則不會。

## 設定

### 1. 後端

```bash
cd backend
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

### 2. 新增您的 DeepL 金鑰

**應用程式在首次執行時會要求此資訊** — 啟動它（從步驟 3 開始），設定畫面將引導您取得金鑰並為您儲存。金鑰在儲存前會先與 DeepL 進行比對，因此打字錯誤會立即被偵測到。

若要手動設定：

```bash
cd backend
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
```

開啟 `.env` 並設定您的金鑰：

```
DEEPL_API_KEY=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx
```

請至 [deepl.com/pro-api](https://www.deepl.com/pro-api) 取得。免費方案的金鑰以 `:fx` 結尾 — pdf2zh 會自動偵測此特徵，並將您導向 `api-free.deepl.com`。

`.env` 已被加入 `.gitignore`。**切勿提交真實金鑰。**

設定畫面僅接受來自執行該應用程式的機器所發出的請求：此處沒有登入機制，因此任何會寫入憑證的端點都不得透過網路存取。若您是為他人代管此服務，請自行在 `.env` 設定金鑰。

### 2a. 改用 Claude（Anthropic）翻譯

上傳畫面有**翻譯引擎**選項。選擇 **Claude** 後會出現 Anthropic API 金鑰欄位。這把金鑰：

- 預設**只存在該瀏覽器分頁**（`sessionStorage`），關閉分頁即清除。勾選**在這台裝置記住金鑰**會改存到 `localStorage`——未加密，任何能使用該瀏覽器設定檔的人都可能讀到；共用裝置請不要勾選
- 每次翻譯時傳給你自己的伺服器，只用於該次請求，**不會寫入硬碟，也不會記錄在日誌中**
- 每次上傳各自提供，因此共用同一台電腦的不同使用者可以各用自己的金鑰

選擇 Claude 卻沒有可用的金鑰（欄位沒填、`.env` 也沒有）時，PDF 送出前就會被擋下，並標示金鑰欄位。

金鑰請到 [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) 申請，以 `sk-ant-` 開頭。

**伺服器端備援**——若想統一設定一把共用金鑰：

```bash
# backend/.env
ANTHROPIC_API_KEY=sk-ant-api03-…
CLAUDE_MODEL=claude-haiku-5-5    # default; any Anthropic model id works
ENGINE=claude                    # default for API calls that name no engine
```

編輯 `.env` 後請重新啟動 uvicorn。瀏覽器提供的金鑰一律優先於伺服器端的金鑰，使用者隨時可以覆寫預設值。

**Claude 比 DeepL 多做的事：**

- 從文件前約 12 000 個字元擷取術語表（最多 30 組原文→譯文）與簡短摘要，兩者都會放進系統提示，讓每個段落都能利用整份文件的脈絡。擷取結果以檔案雜湊值快取，同一篇論文再次上傳（例如換一種語言）不會重複呼叫 API。
- 對系統提示使用 Anthropic 提示快取（`cache_control: {"type": "ephemeral"}`）。同一份文件的所有段落共用這段快取前綴，長論文的延遲與費用都會降低。
- 遇到 429 / 529 回應時以指數退避重試（最多 6 次，全域同時最多 3 個請求）。

**模型選擇**——預設 `claude-haiku-5-5`：快速且便宜，適合大量翻譯。想要更高品質可改用 `claude-sonnet-4-6` 等模型，費用也較高。

**公式與引用保留**——系統提示要求 Claude 原樣保留 `{{v0}}`、`{{v1}}`… 佔位符與 `[1]`、`[2]`… 引用標記，測試中有專門的測試項目（`test_placeholder_preservation`）。

### 3. 前端

```bash
cd frontend
npm install
```

## 執行

兩個終端機。

**終端機 1 — 後端** (http://localhost:8000)：

```bash
cd backend
.venv\Scripts\Activate.ps1     # or: source .venv/bin/activate
uvicorn app.main:app --reload
```

**Terminal 2 — 前端** (http://localhost:5173)：

```bash
cd frontend
npm run dev
```

開啟 **http://localhost:5173** 並將 PDF 檔案拖曳至頁面中。

請確認後端運作正常且能識別您的金鑰：

```bash
curl http://localhost:8000/api/health
# {"status":"ok","engine":"deepl","target":"zh-TW","deeplConfigured":true,...}
```

## 使用 Docker 執行

> **尚未實測。** Dockerfile 與 `docker-compose.yml` 已經過審閱，但從未在安裝了 Docker 的機器上建置或執行過。若無法運作，請開 issue 回報。

**大多數使用者應改用 `start.bat` / `start.sh`** — 此方式無需管理員權限、無需重新開機，也無需下載 2GB 的檔案，且能達到相同效果。本節內容適用於已運行 Docker 且希望將此應用程式置於容器中的使用者。

```bash
cp backend/.env.example backend/.env    # then put your key(s) in it
docker compose up -d
```

開啟 **http://localhost:8000**. 單一容器同時承載 API 與預先建置的前端，因此僅需單一埠號，且無需反向代理。

與手動設定相比，有兩點不同：

- **金鑰來自系統環境**，而非首次執行畫面。手動輸入的金鑰
  若將設定寫入瀏覽器，該設定將被封裝在圖片中，並會在下次重新建置時遺失，因此設定畫面會顯示 `.env` 這個路徑。
- **已翻譯的論文存放在一個名為「volume」的資料夾中**（`papers`），而非位於
  `backend/storage`。這正是讓您能夠在不需再次向 DeepL 支付費用的情況下，重新建立包含相同文件的映像檔的關鍵。`docker compose down -v` 則會刪除這些文件。

## 運作原理

由於需要從同一份 PDF 文件中提取不同的內容，因此設有 **兩條處理流程**。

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

**為何需要第二條處理流程。** pdf2zh 採用 PDF 輸入／PDF 輸出的模式：其 `dual.pdf` 產出的是已扁平化的文件，而英文段落與其中文對應段落之間的關聯性，在此過程中會被捨棄。 互動式閱讀器正需要這項關聯，因此會獨立重建此關聯。pdf2zh 仍會產生兩個可下載的 PDF 檔案——這部分並未改變。

**成本**：每篇論文會進行兩次翻譯（一次由 pdf2zh 處理，一次供讀者閱讀），因此使用的 DeepL 字元數約為兩倍。相較於免費方案每月 1,000,000 字元的配額，這通常不成問題；一篇完整的論文約需 40k 字元。

**對應單位為段落，而非句子。** DeepL 經常會合併或拆分句子，因此無法從其輸出結果中可靠地還原句子層級的對應關係。段落對應則完全精確：輸入一個段落，即會得到一個對應的翻譯段落。

上傳檔案與輸出內容均採用 `backend/storage/` 格式撰寫（該檔案已被加入 gitignore 清單）。

### API

| 端點 | 用途 |
|---|---|
| `POST /api/translate` | 多部分 `file`（另可附 `source`、`target`、`engine`、`anthropic_key`）→ `{ jobId, reused }` |
| `GET /api/jobs/{jobId}` | `{ status, progress, stage, files }` |
| `GET /api/jobs/{jobId}/blocks` | 閱讀器資料：將頁面轉換為段落，使用 `bbox`、`source`、`target`、`words` |
| `GET/PUT /api/jobs/{jobId}/annotations` | 兩個窗格皆採用自由手繪筆觸 |
| `POST /api/jobs/{jobId}/word` | `{ word, context }` → 情境感知術語表 |
| `GET /api/jobs/{jobId}/thumb` | 原始文件首頁的 PNG 檔（已快取） |
| `PATCH /api/jobs/{jobId}` | `{ title }` → 重新命名 |
| `DELETE /api/jobs/{jobId}` | 刪除一篇論文及其所有檔案 |
| `POST /api/jobs/{jobId}/cancel` | 真正停止正在執行的任務 |
| `POST /api/detect` | 在翻譯前預測上傳檔案的語言 |
| `GET /api/storage` | 磁碟使用量，包含隱藏的殘留檔案 |
| `POST /api/storage/purge` | 刪除這些殘留檔案 |
| `GET /api/library` | 已翻譯的論文 |
| `GET /api/files/{jobId}/{mono\|dual\|source\|annotated}` | 結果 PDF 檔案、原始上傳檔案，或原始檔案中已燒錄您的手寫標註 |
| `GET /api/health` | 設定檔 + 金鑰狀態 |

## 內容不會重複翻譯

每次上傳都會進行雜湊運算（sha256）。若相同的位元組已翻譯成相同的目標語言，則會重複使用已完成的工作，且 **完全不會呼叫 DeepL** — 已驗證：重複上傳的處理成本為 0 個字元。 完成的任務會寫入 `backend/storage/<id>/`，分別儲存為 `job.json`（元資料）、`blocks.json`（閱讀器資料）及 `annotations.json`（您的評分），並會在啟動時重新載入，因此此設定在重新啟動後仍會保留。過往的論文會顯示在選單畫面中；開啟其中一篇是免費的。

僅會儲存 *已完成* 的任務 —— 執行失敗的任務不會留下任何可重複使用的內容，且其目錄會被刪除，而非保留在磁碟上。

另外三項防護措施，每項皆在評估損失後新增：

- **「取消」確實會取消操作。** 過去它僅會重置畫面：工作程序仍會繼續
  翻譯過程中持續被計費。 現在約三秒鐘就會停止（實測：取消後 25 個字元，相較於剩餘的八頁）。pdf2zh 會透過 `asyncio.CancelledError` 來發出此訊號，此狀態碼**並非**源自 `Exception` —— 單純的 `except Exception` 未能偵測到此狀況，導致工作永遠卡在「執行中」狀態，因此工作執行器會擷取 `BaseException`。
- **速率限制會進行重試**，並採用指數退避機制（2 秒 → 32 秒）。DeepL 的免費版
  該服務層會隨時拒絕請求。當其永久拒絕時，已付費的段落將予以保留，其餘部分則以未翻譯狀態顯示並附帶警告——以往只要一次拒絕，整份部分購買的翻譯就會被捨棄。
- **首先會檢查文件的語言。** 一篇中文論文，其中包含英文 →
  選取的中文內容將全額計費且保持原樣；以一篇四萬字的論文為例，檢測成本約為 250 個字元。系統會發出警告而非直接封鎖，因為在檢測混合文字的論文時，系統可能會出現誤判。
- **「cache」一詞在重新啟動後仍會保留。** 其鍵值曾採用 Python 的`hash()`，即
  該段落會隨每個執行程序隨機生成，因此每次重新啟動都會導致整個快取無法存取，且每個詞彙解釋都必須重新取得——669 個儲存的條目僅涵蓋 259 個不同單字，其中「and」一詞更重複出現了二十次。 現在，金鑰採用 SHA-1 摘要；修復後經測量，重新啟動後的重複查詢所需耗費 0 個字元。舊格式的條目在載入時會被捨棄。

該函式庫將每篇論文以卡片形式呈現，並附有原始文件首頁的縮圖（由 PyMuPDF 渲染並快取為 `thumb.png`，因此卡片網格的顯示並不意味著必須在瀏覽器中解析每個 PDF 檔案）。 每張卡片在實際檔案名稱上方顯示可編輯的標題——重新命名絕不能掩蓋其真實檔案身分——此外還包含一個 ⋮ 選單，用於重新命名或刪除、關鍵字搜尋，以及 A–Z / 日期排序功能。

`job.json` 將檔案名稱與語言識別碼儲存於 **不同的** 鍵下（`source_file` 對比 `source_lang`）。這些鍵曾於 `source` 發生衝突：字典中同時存在兩者，後輸入的條目優先，導致從磁碟讀取的來源語言顯示為 `paper.pdf` —— 因此 `find_reusable()` 始終無法與已還原的任務配對，每次重新上傳都會被重複計費。 舊檔案仍會被讀取，且其語言識別碼會經過正規化處理（`zh-TW` → `zh-hant`），以便舊有工作能與新工作配對。

## 語言

每次上傳時皆可選擇原文與譯文的語言。此選單位於 `backend/app/languages.py`，並透過 `/api/languages` 提供服務，因此 DeepL 程式碼的特殊處理僅需定義一次：

- `EN` 是有效的 **來源**，但不是有效的 **目標**（必須是 `EN-US` / `EN-GB`）。
- `PT` 同理——目標網址應為 `PT-BR` / `PT-PT`。
- **若將 `ZH` 設為目標，即表示「簡體」。** 傳統格式為 `ZH-HANT`。
- `ZH` 是唯一的中文 *原始* 程式碼；此處不區分腳本類型。

所提供的 16 種語言，是透過針對 106 種 DeepL 目標語言進行「來回測試」後，從術語密集的學術文章中篩選而出：這些語言能保留術語，且均為由左至右書寫，這正是 pdf2zh 的版面重建功能所能處理的。 由右至左書寫的目標語言（阿拉伯語、希伯來語）雖然翻譯效果良好，但因 PDF 輸出結果不穩定，故未列入選項。

**仍在翻譯中**的論文若被上傳，會加入當前的翻譯任務，而非啟動第二個任務——若雙擊或開啟第二個分頁，將導致需向 DeepL 支付兩次費用，卻僅獲得相同的工作成果（經測量：662 個字元，而非約 1,320 個字元）。

**輸入與輸出使用相同語言時完全免費。** 例如選擇「英語 → 英語」時，系統會跳過 pdf2zh 和 DeepL 兩項服務：系統僅會萃取段落並排版文件（已驗證：計費 0 個字元，耗時約 1 秒）。在此模式下，翻譯下載功能會被隱藏，因為並未進行任何翻譯。

## 介面語言

使用者介面預設提供全部 16 種語言，並遵循 `navigator.language` 的設定（美國瀏覽器顯示英文，日本瀏覽器顯示日文），同時可在頁首手動進行覆寫設定，該設定將持續生效。`zh-TW` / `zh-Hant-HK` 對應繁體中文，`zh-CN` / `zh-SG` 對應簡體中文；未受支援的語言將回退至英文。

`src/i18n/locales/en.json` 是權威來源。其餘 15 項均為自動生成：

```bash
cd frontend
node scripts/gen-locales.mjs           # fill in missing keys only
node scripts/gen-locales.mjs --force   # retranslate everything
```

該腳本會從 `backend/.env` 讀取 DeepL 金鑰，並將每段附有使用說明的字串（取自 `notes.json`）以 DeepL `context`（不計費）格式傳送，以避免短標籤被盲目翻譯；同時透過 `ignore_tags` 保護 `{placeholders}`。輸出內容已預先儲存，因此 **建置應用程式時無需金鑰，也不會進行任何網路呼叫**。

它在回傳時也會解除 XML 實體的轉義。`tag_handling: 'xml'` 會讓 DeepL 對「&」符號進行轉義，而這些字串會以純文字形式呈現——在加入此功能之前，德文標語一直顯示為「Drag &amp;amp; Drop」。

React 外部的程式碼（API 客戶端）透過 `translate()` 進行翻譯，該連結來自 `src/i18n`，而服務提供者會將其持續指向當前的語言環境。若缺少此設定，新使用者最可能看到的訊息——「後端未運行」——便會在其他部分已本地化的應用程式中，仍維持英文顯示。

**若未使用 `--force`，現有值絕不會被覆寫** — 手動修正的內容在重新生成後仍會保留。這些修正是必要的：使用者介面微文案的機器翻譯不可靠，且生成的檔案確實存在錯誤（例如 `Pen` → 鋼筆，應為 *fountain pen*；`Original` → 原始，此處為形容詞）。 zh-hant 版本的目錄已經人工修正；其餘 14 個版本為機器輸出，可能包含類似錯誤——歡迎提供修正建議。

相對時間戳記刻意**不**存放在目錄中。它們採用 `Intl.RelativeTimeFormat`，因為將「{n} 分鐘前」進行翻譯會產生錯誤的輸出結果（德語翻譯中該數字會重複出現兩次）。

## 閱讀器功能

- **段落連結** — 點擊任一側；對應的文字會高亮顯示，並
  隨即捲入畫面。
- **單字懸停提示** — 將游標懸停於英文單字上時，會以其所在段落為依據顯示該單字的釋義
  DeepL 採用「`context`」的計費方式，因此「the matrix leaves cells anchored」中的 `leaves` 會被翻譯為「使」，而非「葉子」。DeepL 不會針對上下文字元收費（已驗證：145 個字元的上下文僅消耗 6 個字元——僅計「the word」一詞），且每次查詢結果都會快取於 `storage/word-cache.json`，因此重複查詢無需額外費用。 翻譯窗格會同步跟進：當對應段落以「原話」形式出現時，該段落會高亮顯示，且其中會標註術語說明。由於無法依賴單字層級的對應關係——DeepL 回傳的是段落，而非單字對照表——因此當句子被改寫時，系統會直接顯示該段落而不標註內部術語，而非進行推測。
- **撤銷／重做** — 工具列按鈕及 Ctrl+Z / Ctrl+Shift+Z，最多可追溯 50 個步驟。
- **自訂色盤** — 按下 `+` 會開啟作業系統的選色器；按下 編輯 則會在每個色塊上顯示一個 × 符號
  請使用色塊工具將其移除。此調色盤位於 `localStorage`（屬於偏好設定，並非工作的一部分），且其顏色數量絕不會清空至零。
- **註解** — 筆／螢光筆／橡皮擦，自動儲存。**在
  僅提供原文。** 翻譯結果採用重新排版（reflow）的 HTML 格式，而手寫墨跡則為固定座標，因此任何導致文字重新排版的操作都會使標記脫離位置：測量結果顯示，調整分割區大小會導致段落位移數萬像素。 該處的墨跡亦無法匯出，因為流動的面板沒有可將其燒錄的頁面。要正確標記翻譯內容，必須將標記錨定於文字（選取並標示單字），如此才能在重新排版時保留標記；在實現此功能之前，該面板將維持唯讀狀態，而非提供會悄然移位的標記。 筆畫以 **PDF 點** 儲存，因此無論縮放比例為何皆能保持原位，並可作為正規的墨水註解燒錄至真實的 PDF 檔案中（`下載原文+標註`）。儲存機制採用防抖處理，並會在您離開閱讀器或關閉分頁時進行匯出 — 僅是防抖機制本身，便會捨棄在導航離開前最後 600 毫秒內繪製的筆畫。
- **可調整大小的分割視窗** — 拖曳視窗區塊之間的分割線（雙擊以
  recentre）；該比例會在不同論文間被保留。
- **淺色與深色** — **外觀**可跟隨裝置，或固定為淺色或深色。PDF 頁面本身在兩種模式下都維持白色，標示的顏色不會走樣。
- **離線閱讀** — 在閱讀器按**下載以離線閱讀**，論文就會存進瀏覽器。伺服器關閉時仍能開啟，查過的單字仍會顯示釋義，新畫的標註會先存在裝置上，等伺服器恢復後再同步。用瀏覽器的安裝按鈕可把這個 App 開成獨立視窗。這兩項都需要安全網頁——`http://localhost` 算；一般 HTTP 的區網位址不算。

## 注意事項與限制事項

- **數位文本格式的 PDF 檔案效果最佳。** pdf2zh 針對掃描文件的 OCR 功能表現較差。
- `dual.pdf` 這是一份能保留版面的雙語 PDF 文件——它*並非*互動式
  句級連結閱讀器（這是後續階段的功能）。
- 正在處理中的工作仍保存在記憶體中：若在翻譯過程中重新啟動，該次執行將遺失
  （已完成的作品仍存留至今——參見上文）。
- 因系統當機或元數據版本過舊而遺留的目錄，會於
  提供一鍵清理功能的下拉式選單，因為該函式庫無法以其他方式顯示或移除這些項目。
- **論文絕不會自動進行精簡** — 每篇約 4MB，因此一百篇
  論文檔案總大小約為 400MB。當檔案大小超過 50MB 時，下拉選單會顯示累計總量；請從 ⋮ 選單中刪除已處理完畢的論文。
- CORS 列出了 API 所使用的所有動詞。它過去僅允許 GET 和 POST，因此一個
  瀏覽器若直接與後端通訊——任何非透過 Vite 開發代理的方式，包括以靜態方式提供的內建 `dist/`——在預檢階段執行重命名、刪除及儲存標記時，皆會因 400 錯誤而被拒絕。
- **閱讀器的記憶體範圍由視窗決定，而非文件本身。** 頁面畫布
  僅在視口附近進行載入。實測結果：一篇 16 頁的論文，載入前佔用 63.9MB 的畫布空間，載入後約為 1MB，且該數值不再隨頁數增加而增長。
- **JSON 回應會以 gzip 壓縮，PDF 檔案和縮圖則不會。** 讀者
  有效載荷為重複性文字且壓縮效果良好——一篇 16 頁的論文從 275KB 壓縮至 73KB。 由於 PDF 檔案本身已經過壓縮，而對其進行 gzip 壓縮雖可減少 14% 的體積，但傳輸時間卻增加 4.4 倍（從 21 毫秒增至 92 毫秒），因此排除這些方案。
- 閱讀介面中的內容約有 77% 為按字計費的方框，僅用於懸停時顯示詞彙解釋。
  透過 Gzip 壓縮後，整體大小可控制在 75KB 以下，因此將其拆分出來並不值得因此增加額外的請求。
- **請將`zh-Hant`翻譯為繁體中文。** `.env` 中的 `TARGET=zh-TW` 是
  已透過 DeepL 的 `zh-Hant` 服務，將 `app/translate.py` 中的內容進行翻譯。請勿將此網址「簡化」為單純的 `zh` —— 因為 pdf2zh 會將 `zh` 映射為 `zh-Hans`，如此一來您將在不知不覺中獲得 **簡體** 中文版本。
- 從已翻譯的 PDF 文件中複製文字可能會產生
  [CJK 相容性表意文字](https://en.wikipedia.org/wiki/CJK_Compatibility_Ideographs) 針對少數字元（`力` 擷取的結果為 U+F98A 而非 U+529B）。頁面顯示正常；僅文字擷取與搜尋功能受到影響。此問題源自上游嵌入的 Source Han 字型。若您需對輸出結果進行後處理，請使用 `unicodedata.normalize("NFKC", text)` 進行正規化。

## 疑難排解

| 症狀 | 解決方法 |
|---|---|
| `deeplConfigured: false` | `backend/.env` 中缺少 `DEEPL_API_KEY`；編輯後請重新啟動 uvicorn |
| `403` / DeepL 產生的授權錯誤 | 密鑰錯誤，或使用免費密鑰（`:fx`）存取 Pro 端點 |
| 「Claude 拒絕了這把 API 金鑰」 | 金鑰須以 `sk-ant-` 開頭；請檢查翻譯引擎欄位或 `.env` 裡的金鑰 |
| "Claude account has insufficient credits" | 到 [console.anthropic.com](https://console.anthropic.com/) 加值 |
| "Claude is currently overloaded" | 已重試 6 次仍收到 529；請過幾分鐘再試 |
| 首次執行時卡在「分析版面配置」階段 | 系統正在載入 DocLayout-YOLO 模型；請等待其完成 |
| 前端顯示「無法連線至後端」 | uvicorn 未在 8000 埠上運行 |
| `pip install` 在 Python 3.13 以上或 3.9 以下無法運作 | 請使用 Python 3.10、3.11 或 3.12 |
| `ImportError: cannot import name 'TextTranslateRequest'` | 您安裝的 `pdf2zh` 未指定版本號。pdf2zh 會在導入時從騰訊 SDK 導入此組件；版本 3.1.129 已移除此組件。請透過 `pip install -r requirements.txt` 進行安裝，該版本會指定 `tencentcloud-sdk-python-tmt==3.1.121`。 |
| 閱讀器的左側窗格顯示為空白白頁 | pdf.js 無法載入其字型資料。請重新執行 `npm install`（或 `node scripts/copy-pdfjs-assets.mjs`）以填入 `frontend/public/pdfjs/`。若未設定 `standard_fonts/`，未內嵌 base-14 字型的 PDF 檔案將完全無法顯示文字。 |
| 輸出 PDF 為簡體中文，而非繁體中文 | `TARGET` 必須對應至 `zh-Hant` — 請參閱上方的備註 |

---

## 授權條款

**AGPL-3.0 或更新版本。** 請參閱 [授權條款](LICENSE)。

本專案依賴於 AGPL-3.0 組件，因此其本身必須遵循 AGPL-3.0 授權條款：

| 依賴項 | 授權 | 上游專案 |
|---|---|---|
| [pdf2zh / PDFMathTranslate](https://github.com/Byaidu/PDFMathTranslate) | AGPL-3.0 | © Byaidu 及貢獻者 |
| [PyMuPDF](https://github.com/pymupdf/PyMuPDF) (MuPDF 綁定) | AGPL-3.0 | © Artifex Software, Inc. |
| [DocLayout-YOLO](https://github.com/opendatalab/DocLayout-YOLO) | AGPL-3.0 | © OpenDataLab |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`, 閱讀器) | Apache-2.0 | © Mozilla Foundation |

Apache-2.0 與 AGPL-3.0 具有單向相容性，因此捆綁 pdf.js 是可行的；該組合作品仍遵循 AGPL-3.0 授權。

上游的版權與授權聲明均予以保留。對 pdf2zh 或 PyMuPDF 所做的任何修改，亦必須依據 AGPL 授權條款發布。

**AGPL 第 13 條（網路使用）。** 若您將本軟體部署於他人可透過網路使用的環境中，必須向這些使用者提供完整的對應原始碼。應用程式頁尾設有「原始碼」連結，正是基於此原因——**若您部署的是修改版本，請將該連結重新指向您自己的分支（fork）網址。**

PyMuPDF 採用雙重授權，可向 Artifex 購買商業授權；但 pdf2zh 採用社群版 AGPL 授權且無商業選項——因此若以 pdf2zh 為基礎進行開發，則必須採用 AGPL 授權。若不更換這兩項組件，則無法將此專案建構為閉源或專有 SaaS 版本。

## 免責聲明

您有責任確保自己擁有上傳任何文件的翻譯權限，並遵守您所設定之翻譯引擎（DeepL）的使用條款。學術文本的機器翻譯可能包含錯誤——請在依賴翻譯結果前先進行核對。
