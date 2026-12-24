// 출처 젠가 계산. 순수 함수만 두고 Node 전용 API 를 쓰지 않는다 (빌드·브라우저 공용).
//
// 방법론 전제: 남은 답변 = max(0, 답변 수 − 제거한 도메인의 link 답변 합).
// 여러 출처를 함께 인용한 답변도 통째로 빠지고, 도메인끼리 겹치면 두 번 빠질 수 있다.
// 따라서 "감소량은 상한치"이며 남은 답변은 하한치다. 순위는 GenRank 점수가 아니라 답변 수 기준이다.
import { judgeSelfDomain, normalizeDomain } from './self-domain.mjs';

const SEARCH_PREFIX = 'serpapi/';
export const NAVER_BLOG = 'blog.naver.com';
/** "네이버 블로그 빼기" 프리셋이 함께 빼는 도메인. 인용률 통계는 NAVER_BLOG 만 센다. */
export const NAVER_BLOG_HOSTS = [NAVER_BLOG, 'm.blog.naver.com'];
export const GENRANK_DOMAIN = 'genrank.com';

const order = (e) => (Number.isFinite(e.rank) ? e.rank : Number.MAX_SAFE_INTEGER);
const byAnswers = (field) => (a, b) => b[field] - a[field] || order(a) - order(b) || String(a.id).localeCompare(String(b.id));

/** entityId -> Map(domain -> answers) */
function indexLinks(links) {
  const map = new Map();
  for (const l of links ?? []) {
    const domain = normalizeDomain(l.domain);
    const answers = Number(l.answers) || 0;
    if (!domain || answers <= 0) continue;
    if (!map.has(l.entityId)) map.set(l.entityId, new Map());
    const m = map.get(l.entityId);
    m.set(domain, (m.get(domain) ?? 0) + answers);
  }
  return map;
}

export function simulateJenga(entities, links, droppedDomains = []) {
  const dropped = new Set([...droppedDomains].map(normalizeDomain));
  const index = indexLinks(links);

  const before = (entities ?? [])
    .map((e) => ({ ...e, answers: Number(e.answers) || 0 }))
    .sort(byAnswers('answers'))
    .map((e, i) => ({ ...e, position: i + 1 }));

  const after = before
    .map((e) => {
      let removed = 0;
      let topLeft = 0;
      let domainsLeft = 0;
      for (const [domain, n] of index.get(e.id) ?? []) {
        if (dropped.has(domain)) removed += n;
        else {
          domainsLeft += 1;
          topLeft = Math.max(topLeft, n);
        }
      }
      const remaining = Math.max(0, e.answers - removed);
      return {
        ...e,
        remaining,
        removed: e.answers - remaining,
        domainsLeft,
        maxShare: remaining ? Math.min(1, topLeft / remaining) : 0,
      };
    })
    .sort(byAnswers('remaining'));

  const originalFirst = before[0] ? after.find((e) => e.id === before[0].id) : null;
  // 처음부터 공동 1위면 "단독 1위"가 없으므로 뒤집힘이 아니다. 갈라지면 선두를 따로 알린다.
  const wasTiedFirst = before.length > 1 && before[0].answers === before[1].answers;
  // 동점이면 기존 1위를 유지한 것으로 본다. 누군가 "초과"해야 뒤집힘이다.
  const flipped = Boolean(!wasTiedFirst && originalFirst && after[0].remaining > originalFirst.remaining);
  const newFirst = flipped || wasTiedFirst ? (after[0] ?? null) : originalFirst;
  if (!flipped && !wasTiedFirst && originalFirst) {
    after.splice(after.indexOf(originalFirst), 1);
    after.unshift(originalFirst);
  }
  after.forEach((e, i) => (e.newPosition = i + 1));
  // 남은 최대 답변이 0이면 동점이 아니라 "판정 불가"다.
  const allZero = after.length > 0 && after.every((e) => e.remaining === 0);

  const rankChanges = after
    .filter((e) => e.newPosition !== e.position || e.removed > 0)
    .map((e) => ({
      id: e.id,
      name: e.name,
      before: e.position,
      after: e.newPosition,
      answersBefore: e.answers,
      answersAfter: e.remaining,
    }));

  const diverseSurvivors = after
    .filter((e) => e.remaining > 0 && e.remaining >= newFirst.remaining * 0.5 && e.domainsLeft >= 2 && e.maxShare <= 0.4)
    .slice(0, 5);

  return {
    ranking: after,
    originalFirst,
    newFirst,
    flipped,
    wasTiedFirst,
    tiedFirst: !allZero && after.length > 1 && after[0].remaining === after[1].remaining,
    allZero,
    rankChanges,
    diverseSurvivors,
    upperBound: true,
  };
}

/** 도메인 1개 제거로 "단독 1위"가 밀려나는 모든 경우. 처음부터 공동 1위면 빈 배열. */
export function findSingleDropFlips(entities, links) {
  const base = simulateJenga(entities, links);
  if (base.ranking.length < 2 || base.tiedFirst) return [];
  const domains = new Set((links ?? []).map((l) => normalizeDomain(l.domain)).filter(Boolean));
  const flips = [];
  for (const domain of domains) {
    const sim = simulateJenga(entities, links, [domain]);
    if (!sim.flipped) continue;
    const { originalFirst: from, newFirst: to } = sim;
    flips.push({
      domain,
      from: { id: from.id, slug: from.slug, name: from.name, before: from.answers, after: from.remaining },
      to: { id: to.id, slug: to.slug, name: to.name, before: to.answers, after: to.remaining },
      margin: to.remaining - from.remaining,
      tiedNewFirst: sim.tiedFirst,
    });
  }
  return flips.sort((a, b) => b.margin - a.margin || a.domain.localeCompare(b.domain));
}

/**
 * @param {object} categoryData
 *   { entities, links, domains:[{domain,responses,byModel}], totalAnswers, models:[{modelId,collection,answers}] }
 * @param {{curated?: Record<string,string[]>}} [options]
 */
export function computeCategoryMetrics(categoryData, { curated = {} } = {}) {
  const { entities = [], links = [], domains = [], totalAnswers = null, models = [] } = categoryData ?? {};
  const base = simulateJenga(entities, links);
  const first = base.originalFirst;

  const top = [...domains].sort((a, b) => b.responses - a.responses)[0];
  const topDomain =
    top && totalAnswers > 0
      ? { domain: top.domain, responses: top.responses, totalAnswers, ratio: top.responses / totalAnswers }
      : null;

  const selfLinks = [];
  if (first) {
    for (const [domain, answers] of indexLinks(links).get(first.id) ?? []) {
      const { isSelfDomain, matchRule } = judgeSelfDomain(first, domain, curated);
      if (isSelfDomain) selfLinks.push({ domain, answers, matchRule });
    }
  }
  const selfDependency = {
    dependsOnSelf: selfLinks.length > 0,
    domains: selfLinks,
    flipsWithoutSelf:
      selfLinks.length > 0 &&
      !base.tiedFirst &&
      simulateJenga(entities, links, selfLinks.map((s) => s.domain)).flipped,
  };

  const isGenrank = (d) => {
    const host = normalizeDomain(d);
    return host === GENRANK_DOMAIN || host.endsWith(`.${GENRANK_DOMAIN}`);
  };
  const genrankRows = domains.filter((d) => isGenrank(d.domain));
  const genrankSelfCitation = {
    cited: genrankRows.length > 0 || links.some((l) => isGenrank(l.domain)),
    responses: genrankRows.reduce((s, d) => s + (d.responses ?? 0), 0),
  };

  const blog = domains.find((d) => normalizeDomain(d.domain) === NAVER_BLOG);
  const group = (isSearch) => {
    const members = models.filter(
      (m) => (m.collection ? m.collection === 'serp' : m.modelId.startsWith(SEARCH_PREFIX)) === isSearch,
    );
    const answers = members.reduce((s, m) => s + (m.answers ?? 0), 0);
    const responses = members.reduce((s, m) => s + (blog?.byModel?.[m.modelId] ?? 0), 0);
    return { models: members.map((m) => m.modelId), responses, answers, rate: answers ? responses / answers : null };
  };
  const search = group(true);
  const api = group(false);

  return {
    topDomain,
    selfDependency,
    genrankSelfCitation,
    naverBlog: {
      search,
      api,
      gap: search.rate === null || api.rate === null ? null : search.rate - api.rate,
    },
  };
}
