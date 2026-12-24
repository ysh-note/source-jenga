## 작품 이름

하나만 빼 보세요 — AI 추천 1위, 출처 블록 하나를 빼도 버틸까?

## 작품 설명

[누가·언제 여는가]
AI에게 추천 1위를 받고 결제·예약·계약·신청하기 직전, "자기 홈페이지나 블로그 한두 곳만 보고 말한 것 아닌가"를 확인하려는 사람이 엽니다.

[첫 화면 3초 체험]
부동산 관리업체 1위 하우스맨과 출처 젠가 탑이 바로 보입니다. "1위 자사 houseman.co.kr 빼기"를 누르면 탑이 기울고 하우스맨의 4주 답변이 51 → 18로 줄어, 1위가 CBRE Korea 33으로 뒤바뀝니다.
탭으로 조경·동물병원·신용카드 사례에 바로 넘어갑니다. 신용카드는 banksalad.com 하나를 빼면 신한카드 Deep Oil과 하나 트래블로그가 공동 1위가 됩니다.

[실측: 80개 소비 분야, 2026-12-20 주]
1) 단독 1위 72개 분야 중 37개(51.4%)는 출처 하나만 빼도 1위가 뒤집힘
2) 단독 1위가 자사·운영사 홈페이지에 기대는 27개 중 12개(44.4%)는 그 홈페이지를 빼면 1위가 바뀜
3) AI 답변이 genrank.com 자체를 다시 인용한 분야 72/80(90.0%)
4) 네이버 블로그 인용률: 검색형 AI 3종 64.6%, API AI 3종 0.0%
5) 인용 URL 120건 외부 점검: 정상·리디렉션 116건, 차단 3건, 404 1건
검색형 AI는 Naver AI Briefing·Naver AI Tab·Google AI Overviews, API AI는 GPT-6 Luna·Claude Haiku 5.5·Gemini 3.5 Flash-Lite입니다.

[계산 전제]
남은 답변 = 브랜드 답변 수 − 뺀 도메인이 함께 인용된 답변 수. 여러 출처를 함께 쓴 답변도 빠지므로 감소 폭은 상한치이며, 순위는 품질 평가가 아닌 최근 4주 답변 수 기준입니다.

[화면에서 이어지는 다음 행동]
남은 1위의 독립 출처 확인(자사·genrank.com 제외) → 뺀 출처를 제외하고 AI에게 다시 묻는 질문 복사 → 이 상태 공유 → 내 검증함에 담아 다음 측정 주의 1위와 비교. 블록 하나씩 빼기, 자사·블로그·재인용 칩, 되돌리기, 분야·브랜드 검색, AI 모델별 출처 편향 표도 있습니다.

[함께 쓴 바깥 자료·기기 기능]
자사 도메인 대응표(data/brand-domains.json), 외부 URL 120건 HTTP HEAD 점검(404 주소는 링크하지 않음), localStorage 내 검증함, 제외 재질문 클립보드 복사, ?drop= 상태 공유.

[사용한 GenRank API v2 경로 6종]
GET /api/v2/runs
GET /api/v2/models
GET /api/v2/categories
GET /api/v2/categories/{key}/citations
GET /api/v2/categories/{key}/graph
GET /api/v2/categories/{key}/rankings

[디자인]
'에디토리얼 젠가 탑': 종이색 바탕, 초대형 숫자, 오크 우드 블록 10개(2-3-2-3 적층), 붉은 강조 틀. 블록을 빼면 자리가 비고, 1위가 뒤집히면 윗 2층이 기웁니다. Chrome headless 실측(높이 844px)에서 6개 폭(320~1280px) 30/30, 대표 4개 탭(320·390px, 빼기 전후) 80/80 항목 통과.

[오류·지연·빈 결과]
남은 답변 0건은 "판정 불가"와 다시 쌓기 버튼, 검색 색인 지연(1.2초)은 안내문, 로딩 실패는 다시 시도 버튼, 검색 결과 없음은 대신 볼 분야 제안, 2주 이상 미갱신·갱신 실패는 상단 경고, 저장·복사 차단은 이유와 직접 복사 상자를 보여 줍니다. JavaScript가 꺼져도 1위와 출처표는 읽힙니다.

[실행 방법: Node 20 이상, 설치 패키지 없음]
npm run build
npm start (http://localhost:3300)
npm test
npm run refresh (새 측정 주 수집, GENRANK_API_KEY 필요)

배포 주소: https://source-jenga.vercel.app

## 쓴 도구

AI 도구: Claude Sonnet 5.6·Opus 5.6, OpenAI Codex GPT-6.3-Astra, Google Gemini를 설계, 코드 작성·검토, 문서 초안에 사용했습니다.
수치 산출: 화면의 순위·출처·수치는 AI가 생성한 값이 아닙니다. GenRank.com API v2 응답을 규칙 기반 코드(lib/jenga.mjs)로 계산했고, 인용 URL은 외부 HTTP 요청으로 직접 점검했습니다.
글꼴: Pretendard Variable (SIL OFL 1.1)
시연 영상: Chrome headless 화면 녹화 + MeloTTS 한국어 내레이션 + FFmpeg
데이터 출처: GenRank.com API v2 (https://www.genrank.com), 2026-12-20 주 측정값
실행 환경: Node.js 20 이상, 외부 npm 패키지 없음
<!-- 글자 수(공백·줄바꿈 포함, 제목 줄 제외): 작품 설명 1,959자 / 2,000자, 쓴 도구 432자 / 500자 -->
