# 하나만 빼 보세요 (출처 젠가)

**배포 주소:** https://source-jenga.vercel.app · **시연 영상:** https://www.youtube.com/watch?v=_EDhAANVEMo ([docs/demo.mp4](docs/demo.mp4))

AI가 뽑은 추천 1위에서 출처 블록을 하나 빼고, 1위가 버티는지 보는 정적 웹사이트입니다. 데이터는 [GenRank.com](https://www.genrank.com) API v2의 `2026-12-20` 주 측정값입니다.

## 누가, 언제, 무엇을

**누가·언제.** AI에게 추천 1위를 받고 결제·예약·신청하기 직전에 "이거 자기 홈페이지나 블로그 한두 곳만 보고 말한 거 아냐?"가 궁금한 사람.

**첫 화면 3초.** 부동산 관리업체 분야의 1위(하우스맨, 4주 답변 1위이자 GenRank 공식 1위)와 출처 젠가 탑이 바로 보입니다. `1위 자사 houseman.co.kr 빼기`를 누르면 큰 숫자가 `1위 CBRE Korea 33`으로 바뀌고 아래에 `전 1위 하우스맨 51 → 18`이 남습니다(CBRE Korea는 34 → 33, GenRank 공식 3위).

**그다음 화면 안에서 할 수 있는 것**

- 블록을 눌러 하나씩 빼고 다시 끼우기, 칩(`자사` / `블로그`(`blog.naver.com`과 `m.blog.naver.com` 함께) / `재인용`, 다시 누르면 해제), 되돌리기, 초기화
- 남은 1위의 독립 출처 도메인 보기 (자사 홈페이지와 `genrank.com` 제외, 함께 인용된 4주 답변 수와 GenRank 원본 링크). 함께 보이는 URL은 그 도메인에서 이 분야에 인용된 대표 페이지이며 특정 브랜드 전용 글이 아닐 수 있습니다. 404로 확인된 주소는 배지를 달고 링크하지 않습니다.
- 4주 답변 순위 옆에서 GenRank 공식 순위 비교
- 뺀 출처를 빼고 AI에게 다시 물을 질문 복사
- 뺀 상태가 담긴 주소(`?drop=`) 공유
- 대표 사례 4개 전환, 분야·브랜드 검색, 접어 둔 `AI 모델별 출처 차이 보기` 열기

**다시 오는 이유.**

- 상단 `내 검증함` 링크(저장 개수 `(N)`)에서 담아 둔 분야를 엽니다. 담아 두면 다음 측정 주(매주 일요일)에 1위가 유지됐는지 바뀌었는지 바로 비교합니다.
- 블록을 뺀 뒤 `다음 주 알림 (.ics)`을 누르면 다음 측정 주(현재 측정 주 + 7일, 일요일 오전 9시 KST, 이미 지났으면 다가오는 일요일)의 캘린더 일정 파일을 내려받습니다. 분야명, 뺀 출처, 그 상태의 주소가 들어 있고, 파일을 열어 기기 캘린더에 추가합니다.

## 개별 페이지 예시

| 종류 | 주소 |
|---|---|
| 분야 | https://source-jenga.vercel.app/c/services-realestate-property-management |
| 브랜드 | https://source-jenga.vercel.app/e/%ED%95%98%EC%9A%B0%EC%8A%A4%EB%A7%A8 |
| 출처 | https://source-jenga.vercel.app/s/blog.naver.com |
| 방법론 | https://source-jenga.vercel.app/how |

## 실측 (80개 소비 분야, 2026-12-20 주)

| 항목 | 값 |
|---|---|
| 단독 1위 분야 중 출처 하나만 빼도 1위가 뒤집히는 곳 | 37/72 (나머지 8개 분야는 처음부터 공동 1위라 제외) |
| 단독 1위가 자사·운영사 홈페이지에 기대는 분야 중, 빼면 1위가 바뀌는 곳 | 12/27 |
| AI 답변이 `genrank.com` 자체를 다시 인용한 분야 | 72/80 |
| 네이버 블로그 인용률: 검색형 AI 3종 vs API AI 3종 | 64.6% vs 0.0% |
| 인용 URL 외부 점검 | 120건 점검, 정상·리디렉션 116건 (정상 112 · 이동 4 · 차단 3 · 404 없음 1) |

검색형 AI는 Naver AI Briefing, Naver AI Tab, Google AI Overviews이고 API AI는 GPT-6 Luna, Claude Haiku 5.5, Gemini 3.5 Flash-Lite입니다.

### 계산 전제

- 남은 답변 = max(0, 브랜드 답변 수 − 뺀 도메인이 함께 인용된 답변 수)
- 여러 출처를 함께 인용한 답변도 빠지므로 **감소 폭은 상한치**입니다.
- 순위는 GenRank 점수가 아니라 **최근 4주 답변 수** 기준입니다. 품질 평가가 아닙니다. 화면에는 GenRank 공식 순위를 함께 적습니다.
- 브랜드–출처 연결(합산)은 4주, "인용 집계"는 측정 주 1주치라 서로 다른 값입니다.
- 남은 답변이 모두 0건이면 순위를 판정하지 않습니다.
- 기존 단독 1위와 동률이면 역전에서 제외합니다. 기존 1위를 초과한 후보가 있으면 새 선두가 공동 1위여도 역전으로 집계합니다. 동점인 선두는 화면에 "공동 1위"로 씁니다. 처음부터 공동 1위면 역전으로 세지 않고 "공동 1위에서 ○○ 단독 선두로 갈라집니다"라고 씁니다.
- 출처를 뺐을 때 AI가 실제로 어떻게 답할지를 예측하지 않습니다.
- 자사·운영사 홈페이지는 [대응표](data/brand-domains.json) 또는 영문 이름 일치로만 판정합니다(포털·쇼핑몰·앱 장터 등은 제외). 놓치는 도메인이 있을 수 있습니다.

## 잘 안 될 때 화면에 나오는 말

| 상황 | 화면 문구 | 처리 코드 (파일 · 함수) |
|---|---|---|
| 남은 브랜드의 답변이 모두 0건 | `남은 답변이 0건이라 순위를 판정할 수 없습니다` + `블록 다시 쌓기` 버튼 | `lib/render.mjs` `verdictHtml`, `afterHtml` (큰 숫자 `판정 불가`는 `leaderHtml`) |
| 분야 목록(`/data/index.json`)이 1.2초 넘게 걸림 | `분야 목록을 불러오는 중입니다. 연결이 느립니다.` | `public/app.js` `loadIndex` (표시: `search`, `drawBox`) |
| 분야 목록을 못 불러옴 (10초 제한) | `분야 목록을 불러오지 못했습니다.` + `다시 받기` 버튼 | `public/app.js` `loadIndex`, `timeoutSignal`, `failHtml` |
| 오프라인에서 분야 목록 요청 | `인터넷 연결이 끊겨 분야 목록을 받지 못했습니다.` + `다시 받기` 버튼 | `public/app.js` `failHtml` |
| 검색 결과 없음 | `"입력어"에 맞는 분야나 브랜드가 없습니다. 블록 하나로 크게 뒤집히는 분야를 먼저 보세요.` + 분야 링크 | `public/app.js` `search` |
| 측정 주로부터 14일 경과 | `마지막 측정 주(YYYY-MM-DD)로부터 2주가 넘었습니다. 새 측정 주 갱신이 필요합니다.` | `lib/render.mjs` `isStale`, `statusNotice` (열린 뒤 확인: `public/app.js` 시작 코드) |
| 지난 데이터 갱신 실패 | `최근 데이터 갱신에 실패했습니다. (사유: …)` 또는 `YYYY-MM-DD 주 자료는 아직 반영하지 못했습니다.` | 기록: `scripts/refresh.mjs` `writeStatus` → `data/status.json`, 표시: `lib/render.mjs` `statusNotice` |
| 저장 공간 차단 | `이 브라우저가 저장 공간을 막아 검증함을 쓸 수 없습니다.` / `이 브라우저에서는 저장이 막혀 있습니다. "이 상태 공유" 주소를 보관하세요.` | `public/app.js` `readBox`, `drawBox`, `save` |
| 복사 차단 | `자동 복사가 막혀 있습니다. 아래 상자의 글을 직접 복사하세요.` + 선택된 글 상자 | `public/app.js` `copy` |

자바스크립트가 꺼져 있어도 1위, 블록, 출처표는 HTML에서 읽을 수 있습니다.

## 실행

Node 20 이상. 설치할 패키지가 없습니다.

```sh
npm run build        # data/snapshot.json → dist/
npm start            # http://localhost:3300 (빌드 후)
npm test             # 계산·빌드·링크·메타 검사

GENRANK_API_KEY=... npm run refresh    # 새 측정 주 수집 (같은 주면 API 1회로 종료)
npm run refresh -- --from-cache        # 저장해 둔 원시 응답으로 재생성 (API 0회)

npm run og           # 모든 페이지의 1200×630 OG PNG → public/og/
npm run check-phone  # 6폭·4개 탭 화면 실측 → docs/
```

`og`와 `check-phone`은 macOS의 Google Chrome을 씁니다(다른 경로는 `CHROME_PATH`). 배포 빌드는 `public/og/`를 복사만 하므로 Chrome이 필요 없습니다. 데이터를 갱신하면 `npm run og`를 다시 돌립니다.

## 사용한 GenRank.com API v2 경로

- `GET /api/v2/runs`
- `GET /api/v2/models`
- `GET /api/v2/categories`
- `GET /api/v2/categories/{key}/citations`
- `GET /api/v2/categories/{key}/graph`
- `GET /api/v2/categories/{key}/rankings`

원시 응답은 공개하지 않고 요약(`data/snapshot.json`)만 씁니다.

분야(`/c/`) 80 · 브랜드(`/e/`) 398 · 출처(`/s/`) 134 + 홈·`/how` 총 614개 정적 HTML과 고유 제목·설명·OG PNG(614장), `robots.txt`, `sitemap.xml`을 생성합니다.
API 키는 수집 스크립트(`npm run refresh`)의 환경변수로만 사용하며, 새 측정 주를 `/runs`로 감지해 로컬 캐시 후 재빌드·배포합니다.

## 함께 쓴 바깥 자료와 기기 기능

| 구분 | 내용 | 쓰는 곳 |
|---|---|---|
| 자사 도메인 대응표 | `data/brand-domains.json` | 자사 홈페이지 판정 |
| 인용 URL HTTP 실측 | 120건 HEAD 요청, 응답 코드만 확인(본문 정확성은 확인 안 함) | `/how` 표, 첫 화면·분야 페이지의 URL 옆 배지(`열림 200`, `이동`, `차단`, `없음 404`). 404 주소는 링크하지 않음 |
| 캘린더 | `.ics` 파일 내려받기 | 다음 주 알림 |
| 브라우저 저장 공간 | localStorage | 내 검증함 |
| 클립보드 | 복사 (막히면 선택된 글 상자) | 다시 묻기 질문, 공유 주소 |
| 주소 공유 | `/c/{key}?drop=a.com,b.com` | 뺀 상태 그대로 전달 |

## 디자인 규칙

- 뉴욕타임스 그래픽스 × 스위스 에디토리얼. 종이 `#FAF9F6`, 먹 `#111111`, 버밀리온 `#D9381E`(작은 글자는 `#B92C14`), 글꼴은 Pretendard Variable(CDN, 실패하면 시스템 산세리프).
- 탑 위에는 막대 대신 큰 숫자로 1위·2위를 씁니다. 1위가 바뀌면 빨간 숫자와 전 1위의 취소선이 나옵니다.
- 탑은 HTML 버튼 10칸(위에서부터 2-3-2-3)입니다. 블록 하나가 출처 도메인 하나이고, 핵심 블록은 3층 오른쪽에서 삐져나옵니다. 탑에 없는 출처는 아래 출처표에서 뺍니다.
- 블록 구분: 빼면 뒤집히는 핵심 블록(붉은 틀·붉은 바탕·화살표, 둘째 줄에 글로도 표시) · 뒤집힘이 없는 분야의 핵심 블록(먹색 틀) · GenRank 재인용(점선). 합산 숫자는 블록의 설명(`title`, `aria-label`)과 출처표에 있습니다.
- 그라데이션, 그림자, 흐림 유리, 이모지, 보라·파랑을 쓰지 않습니다.
- 버튼 높이 44px 이상, 글자 12px 이상, 가로 넘침 없음.

### 폭별 규칙 (`public/style.css`)

| 폭 | `@media` | 규칙 |
|---|---|---|
| ~359px | `(max-width: 359px)` | 탑 돌출 18px·오른쪽 여백 34px·왼쪽 10px, 블록 간격 5px, 상단 이름 13px, 상단 메뉴 12px·간격 2px |
| 360~430px | 없음 (기본 규칙) | 한 열, 제목 26px, 큰 숫자 48px, 돌출 28px·여백 44px, 블록 간격 6px |
| 431~959px | 없음 (기본 규칙) | 위와 같은 한 열 배치 |
| 960px~ | `(min-width: 960px)` | 제목·탭은 전체 폭, 왼쪽 젠가 480px·오른쪽 순위·근거·출처, 제목 38px, 큰 숫자 64px, 돌출 44px·여백 60px. 높이 700px 이상이면 젠가 고정 |
| 모든 폭 | `(prefers-reduced-motion: reduce)` | 블록 전환 움직임과 층 기울기 없음 |

### 390×844 배치

`npm run check-phone` 실측값(CSS px)입니다. 위에서부터는 문서 위 끝 기준이고, 글자·굵기는 그 요소의 대표 글자 값입니다.

| 순서 | 무엇 | 위에서부터 | 높이 | 폭 | 글자 | 굵기 |
|---|---|---|---|---|---|---|
| 1 | 상단 바 | 0 | 45 | 390 | 15px | 800 |
| 2 | 제목 | 55 | 67 | 358 | 26px | 800 |
| 3 | 상황 한 줄 | 124 | 20 | 358 | 13px | 400 |
| 4 | 대표 사례 탭 | 144 | 45 | 358 | 13px | 800 |
| 5 | 선두 숫자 | 197 | 82 | 358 | 48px | 800 |
| 6 | 젠가 탑 | 289 | 222 | 378 | 12px | 600 |
| 7 | 핵심 빼기 버튼 | 521 | 50 | 358 | 15px | 700 |
| 8 | 칩 | 573 | 44 | 358 | 13px | 600 |
| 9 | 되돌리기·초기화 | 617 | 44 | 358 | 13px | 400 |
| 10 | 판정 문장 | 667 | 43 | 358 | 14px | 400 |

### 화면

| 320px | 390px | 1280px |
|---|---|---|
| ![320px 첫 화면](docs/w320.png) | ![390px 첫 화면](docs/w390.png) | ![1280px 첫 화면](docs/w1280.png) |

390px에서 첫 블록을 뺀 뒤:

![블록 제거 후](docs/phone2.png)

검사 결과 전체: [docs/phone-check.md](docs/phone-check.md)

## 만든 도구

- AI 도구: Claude Sonnet 5.6·Opus 5.6, OpenAI Codex GPT-6.3-Astra, Google Gemini (설계, 코드 작성·검토, 문서 초안)
- 수치 산출: 화면의 순위·출처·수치는 AI 생성이 아니라 GenRank.com API v2 응답과 규칙 기반 코드(`lib/jenga.mjs`), 외부 HTTP 점검으로 계산했습니다.
- 글꼴: Pretendard Variable (SIL OFL 1.1)
- 시연 영상: Chrome headless 화면 녹화 + MeloTTS 한국어 내레이션 + FFmpeg ([docs/demo.mp4](docs/demo.mp4), `scripts/record-demo.mjs`)
