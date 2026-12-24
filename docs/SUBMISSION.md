## 작품 이름

하나만 빼 보세요 — AI 추천 1위, 출처 블록 하나를 빼도 버틸까?

## 작품 설명

[누가·언제·첫 화면]
AI 추천 1위를 받고 계약·예약·신청하기 직전, 자사 홈페이지나 블로그에 치우친 답인지 확인하려는 사람이 엽니다. 부동산 관리업체의 "1위 자사 houseman.co.kr 빼기"를 누르면 하우스맨 51→18, CBRE Korea 33으로 1위가 바뀝니다.

[실측: 80개 소비 분야, 2026-12-20 주]
· 출처 하나로 1위 역전: 단독 1위 37/72(51.4%)
· 자사·운영사 홈페이지를 빼면 바뀜: 12/27(44.4%)
· genrank.com 재인용: 72/80(90.0%)
· blog.naver.com 인용률: 검색형 AI 3종 64.6%(1129/1748), API AI 3종 0.0%(0/1749)
· 외부 URL 120건: 정상·리디렉션 116, 차단 3, 404 1 (URL 옆 "열림 200" 같은 배지)

[계산]
max(0, 답변 수 − 뺀 도메인의 동시 인용 답변 수 합). 감소 폭은 상한치. 4주 답변 순위이며 GenRank 공식 순위는 따로 표시.

[다음 행동·재방문]
독립 출처 확인 → 제외 재질문 복사 → ?drop= 공유 → 상단 "내 검증함"(localStorage)에서 새 주 1위 변화 비교. "다음 주 알림 (.ics)"은 다음 측정 주 일요일 9시(KST) 캘린더 일정 파일(분야·URL·뺀 출처)을 내려받습니다.

[바깥 자료·기기 기능]
자사 도메인 대응표, 외부 URL HTTP HEAD 실측(404는 링크 없음), localStorage, 클립보드, 캘린더(.ics), 공유 주소

[GenRank API v2 경로 6종]
GET /api/v2/runs
GET /api/v2/models
GET /api/v2/categories
GET /api/v2/categories/{key}/citations
GET /api/v2/categories/{key}/graph
GET /api/v2/categories/{key}/rankings

[검색 노출·GenRank 연결]
/c/ 80·/e/ 398·/s/ 134·홈·/how, 총 614개 정적 HTML. 고유 제목·설명·OG PNG 614장, robots.txt·sitemap.xml. GenRank 링크와 측정 주 표시. 예:
https://source-jenga.vercel.app/c/services-realestate-property-management
https://source-jenga.vercel.app/e/%ED%95%98%EC%9A%B0%EC%8A%A4%EB%A7%A8
https://source-jenga.vercel.app/s/blog.naver.com
https://source-jenga.vercel.app/how

[디자인·모바일]
큰 숫자와 나무 10블록(2-3-2-3). Chrome 실측 6폭 30/30, 4탭 80/80 통과. 배치표·폭별 규칙·화면은 README에 있습니다.

[오류·지연·빈 결과]
public/app.js: 목록 10초 제한, 1.2초 지연 안내, 실패·오프라인 "다시 받기", 빈 결과 제안, 저장·복사 차단 안내.
lib/render.mjs: 0건 판정 불가, 갱신 실패·14일 경과 경고.

[실행·갱신]
npm run build / start / test / refresh. refresh는 GENRANK_API_KEY로 새 주를 감지·캐시하며 이후 재빌드·배포합니다.
배포: https://source-jenga.vercel.app

## 쓴 도구

AI 도구: Claude Sonnet 5.6·Opus 5.6, OpenAI Codex GPT-6.3-Astra, Google Gemini를 설계, 코드 작성·검토, 문서 초안에 썼습니다.
수치 산출: 화면의 순위·출처·수치는 AI가 생성한 값이 아닙니다. GenRank.com API v2 응답을 규칙 기반 코드(lib/jenga.mjs)로 계산했고, 인용 URL은 외부 HTTP 요청으로 점검했습니다.
글꼴: Pretendard Variable (SIL OFL 1.1)
시연 영상: Chrome headless 화면 녹화 + MeloTTS 한국어 내레이션 + FFmpeg (https://www.youtube.com/watch?v=_EDhAANVEMo)
데이터 출처: GenRank.com API v2 (https://www.genrank.com), 2026-12-20 주 측정값
실행 환경: Node.js 20 이상, 외부 npm 패키지 없음
