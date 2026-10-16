# Parapaper

[English](../README.md) | [繁體中文](README_zh-TW.md) | [简体中文](README_zh-CN.md) | [日本語](README_ja.md) | 한국어

**웹사이트:** [parapaper.app](https://parapaper.app) · **연락처:** [founder@parapaper.app](mailto:founder@parapaper.app)

학술 논문을 번역본과 나란히 읽을 수 있는 로컬 웹 앱. PDF 파일을 업로드하면 대화형 병렬 읽기 기능을 이용할 수 있습니다. 단락을 클릭하면 해당 번역과 연결되고, 단어 위에 마우스를 올리면 의미를 확인할 수 있으며, 원문에 주석을 달 수도 있습니다. 또한 레이아웃, 수식, 그림이 그대로 유지된 **양국어** 및 **번역본 전용** PDF 파일을 다운로드할 수 있습니다.

번역은 [pdf2zh (PDFMathTranslate)](https://github.com/Byaidu/PDFMathTranslate)를 통해 이루어지며, 본 프로젝트는 이를 기반으로 한 FastAPI + React 프론트엔드입니다.

---

## 빠른 시작

**DeepL API 키**([무료로 발급받기](https://www.deepl.com/pro-api) — 키는 `:fx`로 끝남)가 필요합니다. 그 밖에 필요한 것은 Parapaper를 어디에서 받느냐에 따라 다릅니다.

### 릴리스 zip으로 설치

릴리스 zip에는 빌드된 인터페이스가 들어 있으므로 **미리 설치할 것이 없습니다**. Python도 Node.js도 필요 없습니다.

1. [Releases 페이지](https://github.com/LittleBlack0001/parapaper/releases)에서 `parapaper-v<버전>.zip`(예: `parapaper-v0.1.0.zip`)을 내려받아 압축을 풉니다.
2. **Windows** — `start.bat`을 더블클릭합니다. **macOS / Linux** — `./start.sh`를 실행합니다.

### GitHub 소스로 설치

GitHub에서 clone한 소스에는 빌드된 인터페이스가 들어 있지 않습니다. 먼저 **[Node.js](https://nodejs.org) 20 이상**을 설치하세요. 인터페이스를 한 번 빌드하는 데만 쓰이며, 그 빌드 도구(pdf.js, Tailwind CSS)가 Node.js 20을 요구합니다.

```bash
git clone https://github.com/LittleBlack0001/parapaper.git
cd parapaper
./start.sh          # Windows: start.bat
```

### 첫 실행에서 하는 일

`start.bat` / `start.sh`는 [uv](https://docs.astral.sh/uv/)가 없으면 자동으로 설치하고(관리자 권한 불필요), 이를 이용해 **Python 3.12**와 의존성을 내려받습니다. 따라서 Python을 미리 설치할 필요가 없습니다. 소스로 설치한 경우에는 인터페이스도 빌드합니다. 첫 실행은 몇 분 걸리고 인터넷 연결이 필요하며, 이후에는 몇 초 만에 시작됩니다. 그런 다음 **http://localhost:8000**을 열고(`start.bat`은 자동으로 엽니다) 설정 화면에 DeepL 키를 붙여 넣으세요.

직접 설치한 Python을 쓰려면 버전이 **3.10, 3.11, 3.12** 중 하나여야 합니다. pdf2zh 1.9는 3.10 이상이 필요하며 3.13 이상에서는 실행되지 않습니다.

### paper.exe (Windows)

`paper.exe`는 같은 설정을 런처로 수행하지만 세 가지가 다릅니다. 이미 설치된 Python 3.10–3.12를 먼저 사용하고 없을 때만 내려받으며, 서버가 준비되면 브라우저를 자동으로 열고, **8000번 포트가 사용 중이면 다른 포트를 골라** 어떤 포트인지 알려 줍니다. 이 저장소에는 포함되어 있지 않습니다. 바이너리는 누구도 검토할 수 없는 유일한 것이기 때문입니다. `python build-exe.py`로 직접 빌드하거나 Releases 페이지에서 받으세요. 소스에서 실행할 때는 이것 역시 Node.js 20 이상이 필요합니다.

> 모든 설정을 직접 수행하고 싶다면, 아래의 [설정](../README.md#setup)을 참조하십시오.
> 또한 [Docker 옵션](../README.md#running-with-docker)(아직 테스트되지 않음)도 있습니다.

## 런처 및 아이콘 생성

두 가지 모두 선택 사항이며, 이 파일들이 없어도 소스 코드만으로 모든 기능이 정상적으로 실행됩니다.

```bash
python frontend/scripts/make-icons.py   # icon.svg -> PNGs + icon.ico
pip install pyinstaller
python build-exe.py                     # -> paper.exe (~7.6 MB)
```

`paper.exe` `launcher.py`만 포함되어 있으며, 이는 표준 라이브러리(stdlib)만으로 구동되며 전체 내용을 읽을 수 있습니다. 이는 앱의 고정된 복사본이 아닙니다. PyMuPDF와 onnxruntime을 함께 묶으면 용량이 수백 메가바이트에 달할 뿐만 아니라, 이들이 포함하는 네이티브 라이브러리 문제로 인해 오류가 발생할 수 있습니다. 대신 런처가 실제 애플리케이션을 설정하고 실행합니다.

배포하기 전에 알아두어야 할 두 가지 사항: PyInstaller 바이너리는 바이러스 백신에서 오탐으로 자주 감지되며, 서명되지 않은 바이너리의 경우 첫 실행 시 SmartScreen 경고가 표시됩니다. 이 두 가지 모두 서명되지 않은 오픈소스 도구에서는 정상적인 현상이며, 코드 자체로는 해결할 수 없는 문제입니다.

## 요구 사항

수동으로 설정할 때 참고하세요. `start.bat` / `start.sh`는 Python을 자동으로 내려받습니다. Node.js는 릴리스 zip을 사용하는 경우가 아니면 직접 설치해야 합니다.

| 항목 | 버전 | 비고 |
|---|---|---|
| Python | 3.10 – 3.12 | pdf2zh 1.9.11은 3.10 이상이 필요하며 3.13 이상은 지원하지 않습니다 |
| Node.js | 20 이상 | 인터페이스 빌드용. 릴리스 zip에서는 필요 없음 |
| DeepL API 키 | — | 무료 요금제는 월 1,000,000자 제한을 적용합니다 |

**첫 번째 번역 시에는 레이아웃 감지 모델**(DocLayout-YOLO, 약 50MB)이 다운로드됩니다. 이 과정은 시간이 오래 걸리지만, 이후 실행은 그렇지 않습니다.

## 설치

### 1. 백엔드

```bash
cd backend
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

### 2. DeepL 키 추가

**앱을 처음 실행할 때 이 정보를 입력하라는 메시지가 표시됩니다** — 앱을 실행하면(3단계부터), 설정 화면에서 키를 발급받는 과정을 안내해 주며 키를 자동으로 저장해 줍니다. 키는 저장되기 전에 DeepL을 통해 검증되므로, 오타가 있으면 즉시 감지됩니다.

대신 수동으로 설정하려면:

```bash
cd backend
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
```

`.env`를 열고 키를 설정하세요:

```
DEEPL_API_KEY=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx
```

[deepl.com/pro-api](https://www.deepl.com/pro-api)에서 키를 발급받으세요. 무료 요금제 키는 `:fx`로 끝납니다. pdf2zh는 이를 감지하여 사용자를 대신해 `api-free.deepl.com`로 연결해 줍니다.

`.env` 는 gitignored로 설정되어 있습니다. **실제 키는 절대로 커밋하지 마십시오.**

설정 화면은 해당 애플리케이션을 실행 중인 컴퓨터에서 보내는 요청만 허용합니다. 여기에는 로그인 기능이 없으므로, 자격 증명을 기록하는 엔드포인트는 네트워크를 통해 접근할 수 없어야 합니다. 다른 사용자를 위해 이 서비스를 호스팅하는 경우, `.env`에서 직접 키를 설정하십시오.

### 2a. DeepL 대신 Claude(Anthropic) 사용하기

업로드 화면에 **번역 엔진** 선택이 있습니다. **Claude**를 선택하면 Anthropic API 키 입력란이 나타납니다. 이 키는:

- 기본적으로 **해당 브라우저 탭에만** 보관되며(`sessionStorage`), 탭을 닫으면 사라집니다. **이 기기에 키 저장**을 선택하면 `localStorage`에 보관됩니다. 암호화되지 않으므로 그 브라우저 프로필을 사용할 수 있는 사람은 누구나 읽을 수 있습니다. 공용 기기에서는 선택하지 마세요
- 번역할 때마다 자신의 서버로 전송되어 해당 요청에만 사용되며, **디스크에 기록되거나 로그에 남지 않습니다**
- 업로드마다 따로 지정하므로, 한 컴퓨터를 함께 쓰는 여러 사용자가 각자 자신의 키를 쓸 수 있습니다

Claude를 선택했는데 사용할 키가 없으면(입력란이 비어 있고 `.env`에도 없으면) PDF를 보내기 전에 업로드가 중단되고 키 입력란이 강조 표시됩니다.

키는 [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys)에서 발급받을 수 있으며 `sk-ant-`로 시작합니다.

**서버 측 대체 키** — 공용 키를 한 번만 설정하려면:

```bash
# backend/.env
ANTHROPIC_API_KEY=sk-ant-api03-…
CLAUDE_MODEL=claude-haiku-5-5    # default; any Anthropic model id works
ENGINE=claude                    # default for API calls that name no engine
```

`.env`를 수정한 뒤 uvicorn을 다시 시작하세요. 브라우저에서 제공한 키가 항상 서버 측 키보다 우선하므로, 사용자는 언제든지 기본값을 덮어쓸 수 있습니다.

**Claude가 DeepL과 다른 점:**

- 문서 앞부분 약 12 000자에서 용어표(원문→번역 최대 30쌍)와 짧은 요약을 추출해 시스템 프롬프트에 넣으므로, 모든 단락이 문서 전체의 맥락을 활용합니다. 추출 결과는 파일 해시로 캐시되어, 같은 논문을 다시 업로드해도(예: 다른 언어로 번역할 때) API를 두 번 호출하지 않습니다.
- 시스템 프롬프트에 Anthropic 프롬프트 캐싱(`cache_control: {"type": "ephemeral"}`)을 사용합니다. 한 문서의 모든 단락이 이 캐시된 접두부를 공유하므로, 긴 논문일수록 지연 시간과 비용이 줄어듭니다.
- 429 / 529 응답은 지수 백오프로 재시도합니다(최대 6회, 전체 동시 요청은 최대 3개).

**모델 선택** — 기본값은 `claude-haiku-5-5`로, 빠르고 저렴해 번역량이 많은 작업에 적합합니다. 더 높은 품질이 필요하면 `claude-sonnet-4-6` 등으로 바꿀 수 있지만 비용도 늘어납니다.

**수식과 인용 보존** — 시스템 프롬프트는 `{{v0}}`, `{{v1}}`… 자리 표시자와 `[1]`, `[2]`… 인용 표시를 원문 그대로 유지하도록 Claude에 지시합니다. 이를 확인하는 전용 테스트(`test_placeholder_preservation`)도 있습니다.

### 3. 프론트엔드

```bash
cd frontend
npm install
```

## 실행

두 개의 터미널.

**터미널 1 — 백엔드** (http://localhost:8000):

```bash
cd backend
.venv\Scripts\Activate.ps1     # or: source .venv/bin/activate
uvicorn app.main:app --reload
```

**터미널 2 — 프론트엔드** (http://localhost:5173):

```bash
cd frontend
npm run dev
```

**http://localhost:5173****을 열고 PDF 파일을 페이지 위로 드래그하여 놓으세요.

백엔드가 정상적으로 작동하고 키를 인식하는지 확인하십시오:

```bash
curl http://localhost:8000/api/health
# {"status":"ok","engine":"deepl","target":"zh-TW","deeplConfigured":true,...}
```

## Docker를 사용하여 실행하기

> **아직 테스트되지 않았습니다.** Dockerfile과 `docker-compose.yml`은 검토를 마쳤지만, Docker가 설치된 컴퓨터에서 빌드하거나 실행해 본 적은 없습니다. 작동하지 않으면 이슈를 열어 주세요.

**대부분의 사용자는 대신 `start.bat` / `start.sh`를 사용해야 합니다** — 관리자 권한이 필요 없고, 재부팅할 필요도 없으며, 2GB 용량의 파일을 다운로드할 필요도 없으면서 동일한 결과를 얻을 수 있습니다. 이 섹션은 이미 Docker를 실행 중이며, 이 애플리케이션을 컨테이너 내에서 실행하고자 하는 사용자를 위한 것입니다.

```bash
cp backend/.env.example backend/.env    # then put your key(s) in it
docker compose up -d
```

Open **http://localhost:8000**. 하나의 컨테이너가 API와 빌드된 프론트엔드를 모두 처리하므로, 포트는 하나뿐이며 리버스 프록시는 없습니다.

수동 설치 방법과 다른 점은 두 가지입니다:

- **키(key)는 환경 변수에서 가져오며**, 첫 실행 화면에서 입력하는 것이 아닙니다. 입력한 키는
  브라우저에 저장된 설정은 이미지 내에 기록되어 다음 재빌드 시 손실되므로, 설치 화면에서는 대신 `.env` 경로를 표시합니다.
- **번역된 논문은 지정된 볼륨**(`papers`)에 저장되며,
  `backend/storage`. 이 명령어를 사용하면 DeepL에 동일한 문서에 대해 다시 비용을 지불하지 않고도 이미지를 재구축할 수 있습니다. `docker compose down -v`는 해당 문서를 삭제합니다.

## 작동 원리

동일한 PDF 파일에서 서로 다른 정보를 추출해야 하므로 **두 가지 파이프라인**이 있습니다.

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

**두 번째 파이프라인이 존재하는 이유.** pdf2zh는 PDF 입력/PDF 출력 방식입니다. 즉, 이 도구의 `dual.pdf`는 평면화된 문서이며, 이 과정에서 영어 단락과 그에 대응하는 중국어 단락 간의 연결 관계는 제거됩니다. 대화형 리더는 바로 그 연결 관계가 필요하기 때문에, 이를 별도로 재구축합니다. pdf2zh는 여전히 두 개의 다운로드 가능한 PDF 파일을 생성하며, 이 부분은 변경되지 않았습니다.

**비용**: 각 논문은 두 번 번역됩니다(pdf2zh를 통해 한 번, 독자를 위해 한 번). 따라서 DeepL에서 사용하는 문자 수가 대략 두 배가 됩니다. 무료 요금제의 월 1,000,000자 한도 내에서라면 거의 문제가 되지 않습니다. 전체 논문의 분량은 약 40k입니다.

**세분화 단위는 문장이 아닌 단락입니다.** DeepL은 문장을 자주 병합하거나 분할하므로, 출력 결과에서 문장 단위의 정렬을 신뢰할 수 있게 복원할 수 없습니다. 단락 단위의 정렬은 정확합니다. 원문의 한 단락이 입력되면, 번역본의 한 단락이 출력됩니다.

업로드 및 출력 파일은 `backend/storage/` 라이선스 하에 작성됩니다(gitignored).

### API

| 엔드포인트 | 목적 |
|---|---|
| `POST /api/translate` | multipart `file` (+ `source`, `target`, `engine`, `anthropic_key`) → `{ jobId, reused }` |
| `GET /api/jobs/{jobId}` | `{ status, progress, stage, files }` |
| `GET /api/jobs/{jobId}/blocks` | 리더 데이터: 페이지 → 단락 (`bbox`, `source`, `target`, `words`) |
| `GET/PUT /api/jobs/{jobId}/annotations` | 양쪽 패널 모두에 자유형 선 그리기 |
| `POST /api/jobs/{jobId}/word` | `{ word, context }` → 문맥에 따른 용어 해설 |
| `GET /api/jobs/{jobId}/thumb` | 원본의 첫 페이지 (PNG, 캐시됨) |
| `PATCH /api/jobs/{jobId}` | `{ title }` → 이름 변경 |
| `DELETE /api/jobs/{jobId}` | 논문 및 관련 파일 모두 삭제 |
| `POST /api/jobs/{jobId}/cancel` | 실행 중인 작업을 완전히 중지하는 방법 |
| `POST /api/detect` | 번역하기 전에 업로드된 파일의 언어를 추측하기 |
| `GET /api/storage` | 디스크 사용량 (보이지 않는 잔여 파일 포함) |
| `POST /api/storage/purge` | 남은 파일 삭제 |
| `GET /api/library` | 이미 번역된 논문 |
| `GET /api/files/{jobId}/{mono\|dual\|source\|annotated}` | 결과 PDF, 원본 업로드 파일, 또는 필기 내용이 영구적으로 기록된 원본 |
| `GET /api/health` | 설정 + 키 상태 |

## 동일한 내용은 두 번 번역되지 않습니다.

모든 업로드 파일은 해시(sha256) 처리됩니다. 동일한 바이트 데이터가 이미 동일한 대상 언어로 번역된 경우, 완료된 작업이 재사용되며 **DeepL은 전혀 호출되지 않습니다** — 확인 결과: 중복 업로드 시 처리 비용은 0자입니다. 완료된 작업은 `backend/storage/<id>/`에 `job.json` (메타데이터), `blocks.json` (리더 데이터), `annotations.json` (사용자 표시) 형식으로 저장되며, 시작 시 재로드되므로 재시작 후에도 유지됩니다. 과거 논문은 드롭다운 화면에 표시되며, 하나를 여는 것은 무료입니다.

*완료된* 작업만 저장됩니다. 실행에 실패한 경우 재사용할 수 있는 데이터가 남지 않으며, 해당 디렉터리는 디스크에 남겨두지 않고 삭제됩니다.

손실을 측정한 후 각각 추가된 세 가지 추가 보호 조치:

- **'취소'는 실제로 취소를 수행합니다.** 예전에는 화면만 초기화했을 뿐, 작업자는 계속
  번역 중이었는데 계속 요금이 청구되고 있었습니다. 이제 약 3초 만에 중단됩니다(측정 결과: 취소 후 25자, 남은 8페이지 대비). pdf2zh는 이를 `asyncio.CancelledError`로 알리는데, 이는 `Exception`에서 파생된 것이 **아닙니다** — 단순한 `except Exception`는 이를 감지하지 못해 작업이 영원히 "실행 중" 상태로 멈춰버렸기 때문에, 작업 실행기는 `BaseException`를 감지합니다.
- **요청 제한에 걸린 경우** 지수적 백오프(2초 → 32초) 방식으로 재시도됩니다. DeepL의 무료
  이 서비스는 요청을 쉽게 거부합니다. 영구적으로 거부될 경우, 이미 대금을 지불한 문단은 유지되고 나머지는 번역되지 않은 상태로 표시되며 경고 메시지가 나타납니다. 이전에는 한 번의 거부만으로도 부분적으로 구매한 번역 전체가 폐기되었습니다.
- **먼저 문서의 언어를 확인합니다.** 영어로 작성된 중국 논문 →
  선택된 중국어 부분은 전액 청구되며 변경 없이 반환됩니다. 논문 한 편당 4만 자 중 약 250자 정도만 감지 비용이 발생합니다. 혼합 문자 체계가 사용된 논문의 경우 감지 과정에서 오류가 발생할 수 있으므로, 차단보다는 경고만 표시됩니다.
- **'cache'라는 단어는 재시작 후에도 유지됩니다.** 이 키는 한때 Python의 ``hash()``를 사용했는데,
  이 단락은 프로세스마다 무작위로 생성되므로, 재시작할 때마다 전체 캐시에 접근할 수 없게 되어 각 용어 설명이 다시 불러와졌습니다. 저장된 669개의 항목은 고유 단어 259개만을 다루었으며, 그중 "and"는 20번이나 중복되어 있었습니다. 이제 키는 SHA-1 다이제스트로 변경되었으며, 수정 후 측정한 결과 재시작 후 반복 조회 시 0자만 소요됩니다. 구 형식의 항목은 로드 시 자동으로 삭제됩니다.

이 라이브러리는 각 논문을 원본 첫 페이지의 썸네일이 포함된 카드 형태로 표시합니다(PyMuPDF로 렌더링되어 `thumb.png`에 캐시되므로, 카드 격자 형태로 표시된다고 해서 브라우저에서 모든 PDF를 파싱하는 것은 아닙니다). 각 카드에는 실제 파일 이름 위에 편집 가능한 제목이 표시되며(파일 이름을 변경하더라도 실제 파일이 무엇인지 반드시 식별 가능해야 함), 이름 변경 또는 삭제를 위한 ⋮ 메뉴, 키워드 검색, A–Z/날짜별 정렬 기능이 제공됩니다.

`job.json` 파일 이름과 언어 ID를 **별도의** 키(`source_file` 대 `source_lang`)로 저장합니다. 한때 `source`에서 키 충돌이 발생했습니다. 사전(dict)에 두 항목이 모두 존재했으나, 나중에 추가된 항목이 우선 적용되어 원본 언어가 디스크에서 `paper.pdf`로 불러와졌습니다. 그 결과 `find_reusable()`는 복원된 작업과 일치하지 않았고, 재업로드할 때마다 요금이 다시 청구되었습니다. 기존 파일은 여전히 읽혀지며, 해당 파일의 언어 ID는 정규화됩니다(`zh-TW` → `zh-hant`). 이를 통해 기존 작업이 새로운 작업과 일치하도록 합니다.

## 언어

업로드할 때마다 원문 언어와 번역 언어를 선택합니다. 이 메뉴는 `backend/app/languages.py`에 위치하며 `/api/languages`를 통해 제공되므로, DeepL 코드의 특이점은 정확히 한 번만 정의됩니다:

- `EN` 는 유효한 **원문**이지만 유효한 **번역문**은 아닙니다(`EN-US` / `EN-GB`이어야 함).
- `PT` 마찬가지로 — 대상은 `PT-BR` / `PT-PT`이어야 합니다.
- **대상으로 지정된 '`ZH`'은 '간체자'를 의미합니다.** '전통체'는 `ZH-HANT`입니다.
- `ZH` 는 유일한 중국어 *소스* 코드이며, 스크립트 유형을 구분하지 않습니다.

제공되는 16개 언어는 전문 용어가 많은 학술 문장을 대상으로 DeepL의 전체 106개 대상 언어를 대상으로 한 왕복 테스트를 통해 선정되었습니다. 이 언어들은 전문 용어를 잘 보존했으며, 모두 왼쪽에서 오른쪽으로 읽는 언어로서 pdf2zh의 레이아웃 재구성 기능이 처리할 수 있는 언어입니다. 오른쪽에서 왼쪽으로 읽는 대상 언어(아랍어, 히브리어)는 번역 품질이 우수하지만, PDF 출력 결과가 불안정하기 때문에 제공 대상에서 제외되었습니다.

**아직 번역 중인** 논문을 업로드하면 별도의 번역 작업이 시작되는 것이 아니라 기존 작업에 추가됩니다. 더블 클릭이나 새 탭을 열면 동일한 작업에 대해 DeepL에 두 번 요금이 청구됩니다(측정 결과: ~1,320자 대신 662자).

**입력 언어와 출력 언어가 동일한 경우 비용이 발생하지 않습니다.** 예를 들어 영어 → 영어를 선택하면 pdf2zh와 DeepL을 모두 건너뜁니다. 독자는 단락을 추출하여 문서를 레이아웃하기만 하면 됩니다(확인 결과: 청구된 문자 수 0자, 소요 시간 약 1초). 이 모드에서는 번역이 이루어지지 않으므로 번역 파일 다운로드 기능이 숨겨져 있습니다.

## 인터페이스 언어

UI는 총 16개 언어로 제공되며, 기본적으로 '`navigator.language`' 원칙을 따릅니다(미국 브라우저에서는 영어가, 일본 브라우저에서는 일본어가 표시됨). 헤더에서 수동으로 설정을 변경하면 해당 설정이 유지됩니다. `zh-TW` / `zh-Hant-HK`는 전통 중국어(Traditional)로, `zh-CN` / `zh-SG`는 간체 중국어(Simplified)로 매핑되며, 지원되지 않는 언어는 영어로 대체됩니다.

`src/i18n/locales/en.json` 이 문서가 신뢰할 수 있는 정보의 원천입니다. 나머지 15개는 생성된 것입니다:

```bash
cd frontend
node scripts/gen-locales.mjs           # fill in missing keys only
node scripts/gen-locales.mjs --force   # retranslate everything
```

이 스크립트는 `backend/.env`에서 DeepL 키를 읽어오고, `notes.json`의 사용법 안내와 함께 각 문자열을 DeepL `context`(무료)로 전송하여 짧은 라벨이 무분별하게 번역되는 것을 방지하며, `{placeholders}`을 `ignore_tags`으로 보호합니다. 출력이 미리 저장되므로 **앱 빌드 시 키가 필요하지 않으며 네트워크 호출도 발생하지 않습니다**.

또한 반환 과정에서 XML 엔티티의 이스케이프를 해제합니다. `tag_handling: 'xml'`을 사용하면 DeepL이 앰퍼샌드를 이스케이프 처리하게 되며, 이러한 문자열은 텍스트로 렌더링됩니다. 이 기능이 추가되기 전까지 독일어 태그라인은 "Drag &amp;amp; Drop"으로 표시되었습니다.

React 외부 코드(API 클라이언트)는 `src/i18n`의 `translate()`를 통해 번역 작업을 수행하며, 제공자는 이 주소를 현재 활성화된 로케일에 맞춰 유지합니다. 이 기능이 없다면, 신규 사용자가 가장 자주 접하게 될 메시지인 "백엔드가 실행 중이 아닙니다"는 나머지 부분이 현지화된 앱 내에서 영어로 표시된 채로 남게 됩니다.

**`--force`를 사용하지 않는 한 기존 값은 절대 덮어쓰이지 않습니다** — 수동으로 수정한 내용은 재생성 후에도 유지됩니다. 이러한 수정이 필요한 이유는 UI 마이크로카피의 기계 번역이 신뢰할 수 없으며, 생성된 파일에 실제 오류가 있었기 때문입니다(`Pen` → 鋼筆, *만년필*; `Original` → 原始, 형용사). zh-hant 카탈로그는 수작업으로 수정되었으며, 나머지 14개는 기계 번역 결과물이라 유사한 오류가 포함될 수 있습니다. 수정 제안을 환영합니다.

상대적 타임스탬프는 의도적으로 카탈로그에 **포함되지** 않습니다. "{n} 분 전"을 번역하면 출력이 깨지는 문제(독일어 번역 시 숫자가 두 번 출력됨)가 발생했기 때문에 `Intl.RelativeTimeFormat`를 사용합니다.

## 리더 기능

- **단락 간 링크** — 양쪽 중 어느 쪽이든 클릭하면, 해당 부분이 강조 표시되고
  화면에 스크롤되어 나타납니다.
- **단어 호버** — 영어 단어 위에 마우스를 올리면 해당 단어의 설명이 해당 단락 내용을 바탕으로 표시됩니다.
  DeepL은 `context` 방식을 사용하므로, "the matrix leaves cells anchored" 문장에서 `leaves`는 葉子가 아닌 使로 번역됩니다. DeepL은 문맥 문자에 대해 요금을 부과하지 않으며(확인 결과: 145자 문맥에 6자만 부과됨 — 단어 자체만), 모든 조회 결과는 `storage/word-cache.json`에 캐시되므로 반복 조회는 무료입니다. 번역 창도 이를 따라갑니다. 일치하는 문단이 강조 표시되고, 그 안에 *문구가 그대로 나타날 때*만 용어 설명이 표시됩니다. 단어 단위의 정렬 정보를 활용할 수 없습니다(DeepL은 단어 매핑이 아닌 문단 단위로 결과를 반환하기 때문). 따라서 문장이 재구성된 경우, DeepL은 추측 대신 해당 문단을 내부 표시 없이 그대로 보여줍니다.
- **실행 취소/다시 실행** — 툴바 버튼 및 Ctrl+Z / Ctrl+Shift+Z, 최대 50단계까지 지원.
- **사용자 지정 팔레트** — ‘`+`’를 누르면 OS 색상 선택기가 열리고, ‘편집’을 누르면 각 항목에 × 표시가 나타납니다.
  제거하려면 스와치를 선택하세요. 이 팔레트는 `localStorage`에 위치하며(작업의 일부가 아닌 환경 설정 항목입니다), 색상 수를 0개로 비울 수는 없습니다.
- **주석** — 펜 / 형광펜 / 지우개 기능을 제공하며, 주석은 자동으로 저장됩니다. **화면에서**
  원본만 제공됩니다.** 번역본은 재흐름되는 HTML이며, 자유형 잉크는 고정 좌표로 되어 있어 텍스트가 다시 줄바꿈되면 표시가 어긋납니다. 분할 영역의 크기 조정은 단락을 수만 픽셀씩 이동시켜야 했습니다. 흐르는 패널에는 잉크를 기록할 페이지가 없기 때문에 해당 잉크도 내보낼 수 없었습니다. 번역본에 올바르게 주석을 달려면 텍스트에 고정(단어 선택 및 강조 표시)해야 하며, 이렇게 하면 텍스트 재배치 시에도 주석이 유지됩니다. 이 기능이 구현되기 전까지는 패널이 읽기 전용 상태로 유지되며, 주석이 제멋대로 이동하는 현상을 방지합니다. 스트로크는 **PDF 포인트** 단위로 저장되므로 어떤 확대/축소 비율에서도 제자리에 고정되며, 실제 PDF(`下載原文+標註`)에 적절한 잉크 주석으로 삽입될 수 있습니다. 저장은 디바운스(debounce) 처리되며, 리더를 종료하거나 탭을 닫을 때 플러시(flush)가 수행됩니다. 이 디바운스 기능만으로도 다른 페이지로 이동하기 전 마지막 600ms 동안 그려진 스트로크는 자동으로 삭제됩니다.
- **크기 조절 가능한 분할** — 창 사이의 구분선을 드래그합니다(더블 클릭하면
  recentre); 이 비율은 논문 간에 유지됩니다.
- **라이트와 다크** — **외관**에서 기기 설정을 따르거나 라이트 또는 다크로 고정할 수 있습니다. PDF 페이지 자체는 두 모드 모두 흰색으로 유지되어 형광펜 색이 변하지 않습니다.
- **오프라인 읽기** — 리더에서 **오프라인용 다운로드**를 누르면 그 논문이 브라우저에 저장됩니다. 서버를 꺼도 열 수 있고, 전에 찾아본 단어는 계속 뜻이 표시되며, 새로 그린 표시는 서버가 다시 연결될 때까지 기기에 보관됩니다. 브라우저의 설치 버튼으로 앱을 별도 창으로 실행할 수 있습니다. 두 기능 모두 보안 페이지가 필요합니다. `http://localhost`는 해당되지만 일반 HTTP의 LAN 주소는 해당되지 않습니다.

## 참고 사항 및 제한 사항

- **디지털 텍스트 PDF 파일이 가장 잘 작동합니다.** pdf2zh의 스캔 문서용 OCR 기능은 성능이 떨어집니다.
- `dual.pdf` 는 레이아웃을 보존하는 이중 언어 PDF 파일이며, *대화형*이 아닙니다.
  문장 단위 리더(이는 후속 단계입니다).
- 진행 중인 작업은 여전히 메모리에 남아 있습니다: 번역 도중에 재시작하면 해당 작업이 손실됩니다
  (완성된 문서들은 남아 있습니다 — 위 참조).
- 충돌이나 메타데이터가 포함되지 않은 이전 버전으로 인해 남아 있는 디렉터리는 다음에서 보고됩니다.
  라이브러리에서는 해당 항목을 표시하거나 제거할 수 없으므로, 원클릭 정리 기능이 포함된 드롭 화면입니다.
- **논문은 절대 자동으로 삭제되지 않습니다** — 각 논문의 크기는 대략 4MB이므로, 100개 정도면
  논문 파일의 용량은 약 400MB입니다. 50MB를 초과하면 드롭다운 화면에 누적 용량이 표시됩니다. 더 이상 필요 없는 논문은 ⋮ 메뉴에서 삭제하십시오.
- CORS에는 API에서 사용하는 모든 동사가 나열되어 있습니다. 예전에는 GET과 POST만 허용했기 때문에,
  브라우저가 백엔드와 직접 통신하는 경우(Vite 개발용 프록시를 제외한 모든 경우, 정적으로 제공되는 내장형 `dist/` 포함)에는 이름 변경, 삭제 및 주석 저장이 프리플라이트 단계에서 400 오류와 함께 거부되었습니다.
- **리더의 메모리 용량은 문서가 아닌 창에 의해 제한됩니다.** 페이지 캔버스
  뷰포트 근처에만 배치합니다. 측정 결과: 16페이지 분량의 논문은 이전에는 63.9MB의 캔버스를 차지했으나, 이후에는 약 1MB로 줄어들었으며, 페이지 수가 늘어나도 캔버스 크기는 더 이상 증가하지 않습니다.
- **JSON 응답은 gzip으로 압축되어 있지만, PDF 및 썸네일은 압축되지 않습니다.** 독자
  페이로드는 반복적인 텍스트로 구성되어 있어 압축 효율이 높습니다. 16페이지 분량의 논문 기준 275KB가 73KB로 압축됩니다. PDF 파일은 이미 압축된 상태이며, gzip 압축을 적용했을 때 파일 크기는 14% 줄었지만 전송 시간은 4.4배(21ms에서 92ms로) 증가했으므로, 이러한 방법은 제외합니다.
- 독자용 콘텐츠의 약 77%는 단어별 상자로 구성되어 있으며, 이는 마우스를 올렸을 때 나타나는 설명(호버 글로싱)에만 필요합니다.
  Gzip을 사용하면 전체 용량이 75KB 미만으로 줄어들기 때문에, 별도로 분할하는 데 드는 추가 요청은 그만한 가치가 없습니다.
- **전통 중국어 표기는 `zh-Hant`로 요청되었습니다.** `.env`에 있는 `TARGET=zh-TW`는
  DeepL의 `zh-Hant`를 통해 `app/translate.py`로 번역되었습니다. 이를 단순한 `zh`로 “간소화”하지 마십시오. pdf2zh는 `zh`를 `zh-Hans`로 매핑하므로, 알지 못하는 사이에 **간체** 중국어가 출력될 수 있습니다.
- 번역된 PDF에서 텍스트를 복사하면 다음과 같은 결과가 나올 수 있습니다.
  몇 개의 문자(`力`가 U+529B 대신 U+F98A로 추출됨)에 대한 [CJK 호환 표의문자](https://en.wikipedia.org/wiki/CJK_Compatibility_Ideographs). 페이지는 정상적으로 표시되지만, 텍스트 추출 및 검색 기능에만 문제가 발생합니다. 이는 상위 소스의 내장된 Source Han 글꼴에서 비롯된 문제입니다. 출력을 후처리하는 경우 `unicodedata.normalize("NFKC", text)`를 사용하여 정규화하십시오.

## 문제 해결

| 증상 | 해결 방법 |
|---|---|
| `deeplConfigured: false` | `backend/.env`에서 `DEEPL_API_KEY`가 누락됨; 편집 후 uvicorn을 재시작하십시오 |
| `403` / DeepL의 인증 오류 | 잘못된 키를 사용했거나, Pro 엔드포인트에 무료 키(`:fx`)를 사용함 |
| "Claude가 API 키를 거부했습니다" | 키는 `sk-ant-`로 시작해야 합니다. 번역 엔진 입력란이나 `.env`의 키를 확인하세요 |
| "Claude account has insufficient credits" | [console.anthropic.com](https://console.anthropic.com/)에서 크레딧을 충전하세요 |
| "Claude is currently overloaded" | 6번 재시도했지만 여전히 529가 반환되었습니다. 몇 분 후 다시 시도하세요 |
| 첫 실행 시 "레이아웃 분석 중"에서 멈춤 | DocLayout-YOLO 모델을 불러오는 중이니, 완료될 때까지 기다리세요 |
| 프론트엔드에 "백엔드에 연결할 수 없습니다"라는 메시지가 표시됨 | uvicorn이 8000번 포트에서 실행 중이 아님 |
| Python 3.13 이상 또는 3.9 이하에서 `pip install`이 실패합니다 | Python 3.10, 3.11, 3.12 중 하나를 사용하십시오 |
| `ImportError: cannot import name 'TextTranslateRequest'` | 핀(pins)을 지정하지 않고 `pdf2zh`를 설치하셨습니다. pdf2zh는 임포트 시점에 Tencent SDK에서 이 파일을 불러오는데, 버전 3.1.129에서 해당 기능이 제거되었습니다. `tencentcloud-sdk-python-tmt==3.1.121`를 고정하는 `pip install -r requirements.txt`를 통해 설치하십시오. |
| 리더의 왼쪽 패널은 빈 흰색 페이지입니다 | pdf.js가 글꼴 데이터를 불러올 수 없습니다. `npm install` (또는 `node scripts/copy-pdfjs-assets.mjs`)를 다시 실행하여 `frontend/public/pdfjs/`에 데이터를 채워주십시오. `standard_fonts/` 파일이 없으면 base-14 글꼴이 포함되지 않은 PDF는 텍스트가 전혀 표시되지 않습니다. |
| 출력 PDF는 전통식이 아닌 간체식입니다 | `TARGET`는 `zh-Hant`로 매핑되어야 합니다 — 위의 참고 사항 참조 |

---

## 라이선스

**AGPL-3.0-or-later.** [라이선스](LICENSE)를 참조하십시오.

이 프로젝트는 AGPL-3.0 구성 요소에 의존하므로, 프로젝트 자체도 AGPL-3.0 라이선스를 따라야 합니다:

| 종속성 | 라이선스 | 업스트림 |
|---|---|---|
| [pdf2zh / PDFMathTranslate](https://github.com/Byaidu/PDFMathTranslate) | AGPL-3.0 | © Byaidu 및 기여자 |
| [PyMuPDF](https://github.com/pymupdf/PyMuPDF) (MuPDF 바인딩) | AGPL-3.0 | © Artifex Software, Inc. |
| [DocLayout-YOLO](https://github.com/opendatalab/DocLayout-YOLO) | AGPL-3.0 | © OpenDataLab |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`, 리더) | Apache-2.0 | © Mozilla Foundation |

Apache-2.0은 AGPL-3.0과 일방적으로 호환되므로, pdf.js를 번들로 포함하는 것은 문제없으며, 결합된 저작물은 여전히 AGPL-3.0 라이선스가 적용됩니다.

원본 저작권 및 라이선스 고지는 그대로 유지됩니다. pdf2zh 또는 PyMuPDF에 대한 모든 수정 사항도 AGPL에 따라 공개되어야 합니다.

**AGPL 제13조 (네트워크 사용).** 이 소프트웨어를 다른 사람들이 네트워크를 통해 사용할 수 있도록 배포하는 경우, 해당 사용자에게 완전한 소스 코드를 제공해야 합니다. 앱 하단에 “소스 코드” 링크가 있는 것은 바로 이러한 이유 때문입니다. **수정된 버전을 배포하는 경우, 이 링크를 자신의 포크 URL로 변경하십시오.**

PyMuPDF는 이중 라이선스를 적용하며 Artifex에서 상용 라이선스를 구매할 수 있지만, pdf2zh는 상용 옵션이 없는 커뮤니티 AGPL 라이선스를 따릅니다. 따라서 pdf2zh를 기반으로 개발할 경우 AGPL 적용이 필수입니다. 두 구성 요소를 모두 교체하지 않는 한, 이 프로젝트를 기반으로 한 비공개 소스 또는 독점 SaaS 버전을 구축하는 것은 불가능합니다.

## 면책 조항

사용자는 업로드하는 모든 문서를 번역할 권한이 있는지 확인하고, 설정한 번역 엔진(DeepL)의 서비스 약관을 준수할 책임이 있습니다. 학술 텍스트의 기계 번역에는 오류가 포함될 수 있으므로, 번역 결과를 신뢰하기 전에 반드시 확인하시기 바랍니다.
