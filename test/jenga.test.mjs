import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeCategoryMetrics, findSingleDropFlips, simulateJenga } from '../lib/jenga.mjs';
import { domainLabel, judgeSelfDomain } from '../lib/self-domain.mjs';

const entities = [
  { id: 'a', slug: 'houseman', name: '하우스맨', rank: 1, previousRank: 1, answers: 51 },
  { id: 'b', slug: 'cbre-korea', name: 'CBRE Korea', rank: 2, previousRank: 3, answers: 34 },
  { id: 'c', slug: 'small', name: '작은곳', rank: 3, previousRank: 2, answers: 20 },
];
const links = [
  { domain: 'houseman.co.kr', entityId: 'a', answers: 33 },
  { domain: 'blog.naver.com', entityId: 'a', answers: 5 },
  { domain: 'blog.naver.com', entityId: 'b', answers: 8 },
  { domain: 'cbre.co.kr', entityId: 'b', answers: 7 },
  { domain: 'namu.wiki', entityId: 'b', answers: 6 },
];
const curated = { 'houseman.co.kr': ['하우스맨'], 'soomgo.com': ['숨고'] };

test('자사 도메인을 빼면 1위가 바뀐다', () => {
  const sim = simulateJenga(entities, links, ['www.houseman.co.kr']);
  assert.equal(sim.flipped, true);
  assert.equal(sim.originalFirst.remaining, 18);
  assert.equal(sim.newFirst.name, 'CBRE Korea');
  assert.deepEqual(sim.rankChanges.find((r) => r.id === 'c'), {
    id: 'c', name: '작은곳', before: 3, after: 2, answersBefore: 20, answersAfter: 20,
  });
});

test('남은 답변은 0 아래로 내려가지 않고 동점은 기존 1위를 유지한다', () => {
  const zero = simulateJenga(entities, [{ domain: 'x.com', entityId: 'a', answers: 99 }], new Set(['x.com']));
  assert.equal(zero.ranking.find((e) => e.id === 'a').remaining, 0);
  const tie = simulateJenga(entities, [{ domain: 'x.com', entityId: 'a', answers: 17 }], ['x.com']);
  assert.equal(tie.flipped, false);
  assert.equal(tie.newFirst.id, 'a');
  assert.equal(tie.ranking[0].id, 'a');
});

test('남은 답변이 전원 0건이면 allZero 이고 공동 1위가 아니다', () => {
  const all = entities.map((e) => ({ domain: 'x.com', entityId: e.id, answers: 99 }));
  const sim = simulateJenga(entities, all, ['x.com']);
  assert.deepEqual([sim.allZero, sim.tiedFirst, sim.flipped], [true, false, false]);
  assert.equal(simulateJenga(entities, links).allZero, false);
});

test('앱 장터는 자사 홈페이지로 보지 않는다', () => {
  assert.equal(judgeSelfDomain({ slug: 'apple-fitness' }, 'apps.apple.com').isSelfDomain, false);
  assert.equal(judgeSelfDomain({ slug: 'google-fit' }, 'play.google.com').isSelfDomain, false);
  assert.equal(judgeSelfDomain({ slug: 'apple-fitness' }, 'apple.com').isSelfDomain, true);
});

test('다출처 생존 후보만 diverseSurvivors 에 든다', () => {
  const sim = simulateJenga(entities, links, ['houseman.co.kr']);
  assert.deepEqual(sim.diverseSurvivors.map((e) => e.id), ['b']);
});

test('단일 제거 뒤집힘은 margin 내림차순, 공동 1위는 제외', () => {
  const flips = findSingleDropFlips(entities, [...links, { domain: 'z.kr', entityId: 'a', answers: 20 }]);
  assert.deepEqual(flips.map((f) => [f.domain, f.margin]), [['houseman.co.kr', 16], ['z.kr', 3]]);
  const tied = entities.map((e) => ({ ...e, answers: 10 }));
  assert.deepEqual(findSingleDropFlips(tied, links), []);
  assert.deepEqual(findSingleDropFlips([], []), []);
});

test('카테고리 지표', () => {
  const m = computeCategoryMetrics(
    {
      entities,
      links,
      totalAnswers: 40,
      domains: [
        { domain: 'blog.naver.com', responses: 16, byModel: { 'serpapi/naver-ai-overview': 12, 'openai/x': 4 } },
        { domain: 'genrank.com', responses: 3, byModel: {} },
      ],
      models: [
        { modelId: 'serpapi/naver-ai-overview', collection: 'serp', answers: 20 },
        { modelId: 'openai/x', collection: 'api', answers: 20 },
      ],
    },
    { curated },
  );
  assert.equal(m.topDomain.ratio, 0.4);
  assert.equal(m.selfDependency.dependsOnSelf, true);
  assert.equal(m.selfDependency.flipsWithoutSelf, true);
  assert.deepEqual(m.genrankSelfCitation, { cited: true, responses: 3 });
  assert.ok(Math.abs(m.naverBlog.gap - 0.4) < 1e-9);
});

test('검증 매핑과 영문 일치', () => {
  assert.deepEqual(judgeSelfDomain({ name: '하우스맨' }, 'www.houseman.co.kr', curated), {
    isSelfDomain: true, matchRule: 'curated',
  });
  assert.equal(judgeSelfDomain({ name: '숨고' }, 'soomgo.com', curated).matchRule, 'curated');
  assert.equal(judgeSelfDomain({ name: 'Houseman' }, 'houseman.co.kr').matchRule, 'exact_slug');
  assert.equal(judgeSelfDomain({ slug: 'shinhan-card-deep-oil' }, 'shinhancard.com').matchRule, 'exact_slug');
});

test('플랫폼·짧은 이름·일반 단어·부분 문자열은 자사로 보지 않는다', () => {
  const no = (brand, domain, map) => assert.equal(judgeSelfDomain(brand, domain, map).isSelfDomain, false, domain);
  no({ slug: 'naver' }, 'blog.naver.com');
  no({ slug: 'trip' }, 'kr.trip.com');
  no({ slug: '11st' }, 'search.11st.co.kr');
  no({ slug: 'genrank' }, 'genrank.com');
  no({ name: '네이버' }, 'naver.com', { 'naver.com': ['네이버'] });
  no({ slug: 'abc-jogyeong' }, 'abc.co.kr');
  no({ slug: 'seoul-animal-hospital' }, 'seoul.co.kr');
  no({ name: 'seoul대학' }, 'seoul.co.kr');
  no({ slug: 'shinhancard' }, 'card.com');
  no({ slug: 'lotte-mart' }, 'mart.com');
  no({ name: '하우스맨' }, 'evilhouseman.co.kr', curated);
  assert.equal(domainLabel('search.11st.co.kr'), '11st');
});
