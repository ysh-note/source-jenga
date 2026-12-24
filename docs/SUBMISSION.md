## 작품 이름

하나만 빼 보세요 — AI 추천 1위, 출처 블록 하나를 빼도 버틸까?

## 작품 설명

[누가·언제·첫 화면]
AI 추천 1위를 받고 결제·예약·계약·신청하기 직전, 자사 홈페이지나 블로그에 치우친 답인지 확인하려는 사람이 엽니다. 부동산 관리업체의 "1위 자사 houseman.co.kr 빼기"를 누르면 하우스맨 51→18, CBRE Korea 33으로 1위가 바뀝니다. 탭: 조경·동물병원·신용카드(banksalad.com을 빼면 공동 1위 26).

[실측: 80개 소비 분야, 2026-12-20 주]
· 출처 하나로 1위 역전: 단독 1위 37/72(51.4%)
· 자사·운영사 홈페이지에 기대는 1위가 그곳을 빼면 바뀜: 12/27(44.4%)
· genrank.com을 다시 인용: 72/80(90.0%)
· blog.naver.com 인용률(80개 합산): 검색형 AI 3종 64.6%(1129/1748), API AI 3종 0.0%(0/1749)
· 외부 URL 120건: 정상·리디렉션 116, 차단 3, 404 1
검색형은 Naver AI Briefing·Naver AI Tab·Google AI Overviews, API는 GPT-6 Luna·Claude Haiku 5.5·Gemini 3.5 Flash-Lite입니다.

[계산]
상위 15개 브랜드별 max(0, 답변 수 − 제거 도메인별 동시 인용 답변 수 합). 중복 차감되므로 감소 폭은 상한치. 기존 단독 1위를 초과하면 새 선두가 공동이어도 역전. 4주 답변 순위이며 GenRank 공식 순위는 따로 표시합니다.

[다음 행동·재방문]
독립 출처 확인(자사·genrank.com 제외) → 제외 재질문 복사 → /c/{key}?drop= 공유 → 내 검증함(localStorage)에서 제거 상태를 다시 열고 새 주 1위 변화 비교.
블록 하나씩 빼기, 자사·블로그·재인용 칩, 되돌리기, 분야·브랜드 검색, AI 모델별 출처 편향 표도 있습니다.

[바깥 자료·기기 기능]
data/brand-domains.json+이름 규칙, 외부 URL HTTP HEAD 실측(404 주소는 링크하지 않음), localStorage, 클립보드, 공유 주소

[GenRank API v2 경로 6종]
GET /api/v2/runs
GET /api/v2/models
GET /api/v2/categories
GET /api/v2/categories/{key}/citations
GET /api/v2/categories/{key}/graph
GET /api/v2/categories/{key}/rankings

[검색 노출·GenRank 연결]
/c/ 80·/e/ 398·/s/ 134·홈·/how, 총 614개 정적 HTML. 고유 제목·설명·OG PNG 614장, robots.txt·sitemap.xml. 모든 순위·출처에 GenRank 링크와 측정 주 표시.

[디자인·모바일]
종이색 바탕, 큰 숫자, 오크 우드 10블록(2-3-2-3), 붉은 틀, 역전 시 기울기. Chrome headless(844px): 6폭 30/30, 4탭 전후 80개 검사 통과.
증빙: docs/phone-check.md, phone-layout.md, phone2.png, demo.mp4

[오류·지연·빈 결과]
0건은 판정 불가·다시 쌓기, 검색 1.2초 지연 안내·실패 재시도·빈 결과 제안, 저장 차단은 공유 안내, 복사 차단은 직접 복사 상자. JS 없이도 열람 가능.

[실행·갱신]
npm run build / npm start(localhost:3300) / npm test / npm run refresh
refresh는 수집용 GENRANK_API_KEY로 /runs의 새 주를 감지·캐시하며, 이후 재빌드·배포합니다. 14일 경과 시 상단 경고.
배포: https://source-jenga.vercel.app

## 쓴 도구

AI 도구: Claude Sonnet 5.6·Opus 5.6, OpenAI Codex GPT-6.3-Astra, Google Gemini를 설계, 코드 작성·검토, 문서 초안에 썼습니다.
수치 산출: 화면의 순위·출처·수치는 AI가 생성한 값이 아닙니다. GenRank.com API v2 응답을 규칙 기반 코드(lib/jenga.mjs)로 계산했고, 인용 URL은 외부 HTTP 요청으로 점검했습니다.
글꼴: Pretendard Variable (SIL OFL 1.1)
시연 영상: Chrome headless 화면 녹화 + MeloTTS 한국어 내레이션 + FFmpeg (https://www.youtube.com/watch?v=_EDhAANVEMo)
데이터 출처: GenRank.com API v2 (https://www.genrank.com), 2026-12-20 주 측정값
실행 환경: Node.js 20 이상, 외부 npm 패키지 없음
