// 네트워크 없이 정제 단계를 확인한다. citations·graph 형태는 .cache/probe-report.json 의 실측 스키마를 따랐고,
// nodes·rankings 필드명은 실응답으로 확인하지 못한 가정이다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCategory, classifyStatus, isPublicAddress, selectCategories } from '../scripts/refresh.mjs';

test('카테고리 정제: 상위 도메인·URL 2개 제한, www 병합, 자사 판정', () => {
  const by = (responses) => [{ model_id: 'serpapi/naver-ai-overview', responses, answers: 30 }];
  const url = (n) => ({ url: `https://houseman.co.kr/${n}`, title: 't', responses: n });
  const raw = {
    citations: {
      week_start: '2026-12-20',
      domains: [
        { domain: 'www.houseman.co.kr', type: 'other', responses: 10, urls: [url(1), url(3)], by_model: by(10) },
        { domain: 'houseman.co.kr', type: 'other', responses: 2, urls: [url(2)], by_model: by(2) },
      ],
    },
    graph: {
      nodes: [{ id: 'e1', answers: 20 }],
      sources: {
        entities: [{ id: 'e1', slug: 'houseman', name: '하우스맨', rank: 1 }],
        links: [{ domain: 'houseman.co.kr', entity_id: 'e1', answers: 9 }],
      },
    },
    rankings: { rankings: [{ id: 'e1', rank: 1, previous_rank: 2 }] },
  };
  const c = buildCategory({ key: 'k', name: 'n' }, raw, new Map(), { 'houseman.co.kr': ['하우스맨'] });
  assert.equal(c.totalAnswers, 30);
  assert.equal(c.entities[0].previousRank, 2);
  assert.equal(c.entities[0].selfDomains[0].matchRule, 'curated');
  assert.equal(c.domains.length, 1);
  assert.equal(c.domains[0].responses, 12);
  assert.deepEqual(c.domains[0].urls.map((u) => u.responses), [3, 2]);
});

test('경로에 휴대폰 번호가 든 URL 은 싣지 않는다', () => {
  const urls = ['01012345678/223', '0161234567', 'post/01012345678', 'ok/223012345678'].map((p) => ({ url: `https://blog.naver.com/${p}`, responses: 1 }));
  const raw = {
    citations: { domains: [{ domain: 'blog.naver.com', responses: 4, urls }] },
    graph: { sources: { entities: [{ id: 'e', answers: 5 }], links: [] } },
    rankings: { rankings: [] },
  };
  const c = buildCategory({ key: 'k', name: 'n' }, raw, new Map(), {});
  assert.deepEqual(c.domains[0].urls.map((u) => u.url), ['https://blog.naver.com/ok/223012345678']);
});

test('모델별 최다 출처는 15개로 자르기 전 전체 도메인에서 고른다', () => {
  const domains = Array.from({ length: 20 }, (_, i) => ({
    domain: `d${i}.kr`,
    responses: 100 - i,
    by_model: [{ model_id: 'm', responses: i === 19 ? 3 : 0, answers: 8 }],
  }));
  const raw = {
    citations: { domains, answers: [{ model_id: 'm', cited_answers: 3 }] },
    graph: { sources: { entities: [{ id: 'e', answers: 5 }], links: [] } },
    rankings: { rankings: [] },
  };
  const c = buildCategory({ key: 'k', name: 'n' }, raw, new Map(), {});
  assert.ok(!c.domains.some((d) => d.domain === 'd19.kr'));
  assert.deepEqual(
    [c.models[0].topDomain, c.models[0].topDomainResponses, c.models[0].citedAnswers],
    ['d19.kr', 3, 3],
  );
});

test('카테고리 선정: 조건 필터와 우선 포함, 상위 분야 분산', () => {
  const cat = (key, name_ko, parent_key, extra) => ({ key, name_ko, parent_key, level: 2, questions: 9, brands: 20, ...extra });
  const body = {
    categories: [
      cat('a1', 'A1', 'a', { questions: 30 }),
      cat('a2', 'A2', 'a', { questions: 20 }),
      cat('b1', 'B1', 'b'),
      cat('p', '신용카드', 'a', { questions: 5 }),
      cat('x', 'X', 'b', { brands: 3 }),
    ],
  };
  assert.deepEqual(selectCategories(body, 3).map((c) => c.key), ['p', 'b1', 'a1']);
});

test('URL 점검 분류와 사설 주소 차단', () => {
  assert.deepEqual([200, 301, 404, 410, 403, 429, 500, 405].map(classifyStatus), [
    'ok', 'redirect', 'dead_link', 'dead_link', 'bot_blocked', 'bot_blocked', 'timeout_or_error', 'timeout_or_error',
  ]);
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  assert.equal(isPublicAddress('8.8.8.8'), true);
});
