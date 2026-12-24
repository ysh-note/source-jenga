// GenRank 실데이터 수집·정제.
// 사용: npm run refresh -- [--limit 80] [--force] [--from-cache] [--check-urls 120]
// 원시 응답은 .cache/raw/{week}/ (gitignore), 공개용 요약만 data/snapshot.json 에 남긴다 (약관 §3).
import { lookup } from 'node:dns';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { parseArgs } from 'node:util';
import { computeCategoryMetrics, findSingleDropFlips } from '../lib/jenga.mjs';
import { judgeSelfDomain, normalizeDomain } from '../lib/self-domain.mjs';

const BASE = 'https://www.genrank.com/api/v2';
const ROOT = new URL('../', import.meta.url);
const RAW = new URL('.cache/raw/', ROOT);
const SNAPSHOT = new URL('data/snapshot.json', ROOT);
const STATUS = new URL('data/status.json', ROOT);
const DELAY_MS = 250;
const TOP_BRANDS = 15;
const TOP_DOMAINS = 15;
const URLS_PER_DOMAIN = 2;

const PRIORITY = [
  '신용카드', '스낵 및 과자', '음악학원', '동물병원', '웨딩플래너 및 웨딩홀', '세차 및 디테일링',
  '스파 및 마사지', '부동산 관리업체', '조경 및 정원관리 업체', '캠핑 및 등산 장비', '컴퓨터 및 노트북',
  '인형 및 피규어', '일반의약품 및 상비약', '이삿짐센터', '호텔 및 숙박', '카페 및 베이커리', '향수',
  '조명', '핸드백 및 지갑', 'K-드라마', '한국 영화',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 파일 ----------

async function readJson(url) {
  try {
    return JSON.parse(await readFile(url, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT' || err instanceof SyntaxError) return null;
    throw err;
  }
}

async function writeJson(url, value, space) {
  await mkdir(new URL('./', url), { recursive: true });
  const tmp = new URL(`${url.href}.tmp`);
  await writeFile(tmp, JSON.stringify(value, null, space));
  await rename(tmp, url);
}

// ---------- 인자·키 ----------

function readArgs() {
  const { values } = parseArgs({
    options: {
      limit: { type: 'string', default: '80' },
      force: { type: 'boolean', default: false },
      'from-cache': { type: 'boolean', default: false },
      'check-urls': { type: 'string', default: '120' },
    },
  });
  const limit = Number(values.limit);
  const checkUrls = Number(values['check-urls']);
  if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit 은 1 이상의 정수여야 합니다.');
  if (!Number.isInteger(checkUrls) || checkUrls < 0) throw new Error('--check-urls 는 0 이상의 정수여야 합니다.');
  return { limit, checkUrls, force: values.force, fromCache: values['from-cache'] };
}

async function loadKey() {
  let key = process.env.GENRANK_API_KEY?.trim();
  if (!key) {
    try {
      const text = await readFile(new URL('.env.local', ROOT), 'utf8');
      const named = text.match(/^\s*(?:export\s+)?GENRANK_API_KEY\s*=\s*(.*?)\s*$/m);
      key = named ? named[1].replace(/^(['"])(.*)\1$/, '$2') : text.match(/^\s*(grk_\S+)\s*$/m)?.[1];
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`.env.local 읽기 실패 (${err.code})`);
    }
  }
  // 헤더에 못 넣는 문자가 있으면 fetch 오류 메시지에 키가 찍힐 수 있어 미리 거른다.
  if (!key || key === 'grk_your_key_here' || !/^[\x21-\x7e]+$/.test(key)) return null;
  return key;
}

// ---------- API ----------

class Stop extends Error {}

function makeClient(key) {
  const state = { calls: 0, quotaRemaining: null, waitMs: 0 };

  async function get(path) {
    if (state.quotaRemaining !== null && Number(state.quotaRemaining) <= 0) throw new Stop('API 일일/월 한도 소진');
    if (state.waitMs) {
      console.log(`  분당 한도 소진, ${Math.ceil(state.waitMs / 1000)}초 대기`);
      await sleep(state.waitMs);
    } else if (state.calls) {
      await sleep(DELAY_MS);
    }

    state.calls += 1;
    let res;
    try {
      res = await fetch(`${BASE}${path}`, {
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      throw new Error(`요청 실패 ${path} (${err.name})`);
    }

    state.quotaRemaining = res.headers.get('x-quota-remaining') ?? state.quotaRemaining;
    state.waitMs = 0;
    if (res.headers.get('x-ratelimit-remaining') === '0') {
      // reset 은 남은 초 또는 epoch 초 둘 다 받는다.
      const reset = Number(res.headers.get('x-ratelimit-reset'));
      const seconds = reset > 1e9 ? reset - Date.now() / 1000 : reset;
      state.waitMs = seconds > 0 && seconds <= 120 ? (seconds + 1) * 1000 : 61_000;
    }

    if (res.status === 429) throw new Stop('429 한도 초과');
    if (res.status === 401 || res.status === 403) throw new Stop(`${res.status} 인증/접근 거부`);
    if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
    try {
      return await res.json();
    } catch (err) {
      throw new Error(`JSON 해석 실패 ${path} (${err.name})`);
    }
  }

  return { get, state };
}

// ---------- 응답 해석 ----------

const unwrap = (body) => body?.data ?? body;
const num = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const first = (obj, names) => {
  for (const n of names) if (obj?.[n] !== undefined && obj[n] !== null) return obj[n];
  return undefined;
};
const listOf = (body, ...names) => {
  const root = unwrap(body);
  return Array.isArray(root) ? root : (first(root, [...names, 'items', 'results']) ?? []);
};

function latestRun(body) {
  const runs = listOf(body, 'runs')
    .filter((r) => r.status === 'completed' && /^\d{4}-\d{2}-\d{2}$/.test(r.week_start))
    .sort((a, b) => b.week_start.localeCompare(a.week_start));
  if (!runs.length) throw new Stop('완료된 측정 주가 없습니다');
  return { week: runs[0].week_start, methodology: unwrap(body)?.meta?.methodology_version ?? body?.meta?.methodology_version ?? null };
}

export function selectCategories(body, limit) {
  const all = listOf(body, 'categories');
  const parents = new Set(all.map((c) => c.parent_key).filter(Boolean));
  const names = new Map(all.map((c) => [c.key, c.name_ko]));
  const eligible = all
    .filter((c) => c.key && c.level >= 2 && !parents.has(c.key) && c.questions >= 5 && c.brands >= 10)
    .map((c) => ({
      key: String(c.key),
      name: c.name_ko ?? c.key,
      nameEn: c.name_en ?? null,
      parent: c.parent_key ?? null,
      parentName: names.get(c.parent_key) ?? null,
      questions: c.questions,
      brands: c.brands,
    }))
    .sort((a, b) => b.questions - a.questions || b.brands - a.brands || a.key.localeCompare(b.key));

  const picked = PRIORITY.map((n) => eligible.find((c) => c.name === n)).filter(Boolean).slice(0, limit);
  // 나머지는 지금까지 가장 적게 뽑힌 상위 분야부터 하나씩.
  const count = new Map();
  for (const c of picked) count.set(c.parent, (count.get(c.parent) ?? 0) + 1);
  const rest = eligible.filter((c) => !picked.includes(c));
  while (picked.length < limit && rest.length) {
    let best = 0;
    for (let i = 1; i < rest.length; i += 1) {
      if ((count.get(rest[i].parent) ?? 0) < (count.get(rest[best].parent) ?? 0)) best = i;
    }
    const [c] = rest.splice(best, 1);
    count.set(c.parent, (count.get(c.parent) ?? 0) + 1);
    picked.push(c);
  }
  return picked;
}

function parseRankings(body) {
  const map = new Map();
  for (const r of listOf(body, 'rankings', 'entities', 'brands')) {
    const e = r.entity ?? r.brand ?? r;
    const value = {
      rank: num(r.rank),
      previousRank: num(first(r, ['previous_rank', 'prev_rank', 'rank_previous', 'last_rank'])),
    };
    for (const k of [e.id, e.slug, r.entity_id, r.id, r.slug]) if (k) map.set(String(k), value);
  }
  return map;
}

/** 경로 조각이 휴대폰 번호인 주소(블로그 아이디 등)는 개인 연락처가 드러날 수 있어 싣지 않는다. */
const hasPhoneSegment = (url) => (URL.parse(url)?.pathname.split('/') ?? []).some((s) => /^01[016789]\d{7,8}$/.test(s));

export function buildCategory(info, raw, modelInfo, curated) {
  const graph = unwrap(raw.graph);
  const cit = unwrap(raw.citations);
  const ranks = parseRankings(raw.rankings);

  const nodeAnswers = new Map();
  for (const n of graph?.nodes ?? []) {
    const a = num(first(n, ['responses', 'answers', 'answer_count', 'answers_count', 'count', 'cited_answers']));
    if (a === null) continue;
    for (const k of [n.id, n.slug]) if (k) nodeAnswers.set(String(k), a);
  }

  const entities = (graph?.sources?.entities ?? [])
    .map((e) => {
      const r = ranks.get(String(e.id)) ?? ranks.get(String(e.slug));
      return {
        id: String(e.id),
        slug: e.slug ?? String(e.id),
        name: e.name ?? e.slug,
        rank: r?.rank ?? num(e.rank),
        previousRank: r?.previousRank ?? null,
        answers: num(e.answers) ?? nodeAnswers.get(String(e.id)) ?? nodeAnswers.get(String(e.slug)) ?? null,
      };
    })
    .filter((e) => e.answers !== null)
    .sort((a, b) => b.answers - a.answers || (a.rank ?? 1e9) - (b.rank ?? 1e9))
    .slice(0, TOP_BRANDS);

  const kept = new Set(entities.map((e) => e.id));
  const links = (graph?.sources?.links ?? [])
    .map((l) => ({ domain: normalizeDomain(l.domain), entityId: String(l.entity_id), answers: num(l.answers) ?? 0 }))
    .filter((l) => l.domain && l.answers > 0 && kept.has(l.entityId));

  // www 유무로 갈라진 도메인은 합친다.
  const domainMap = new Map();
  const modelAnswers = new Map();
  for (const d of cit?.domains ?? []) {
    const domain = normalizeDomain(d.domain);
    if (!domain) continue;
    const row = domainMap.get(domain) ?? { domain, type: d.type ?? 'other', responses: 0, urls: [], byModel: {} };
    row.responses += num(d.responses) ?? 0;
    for (const u of d.urls ?? []) {
      if (/^https?:\/\//i.test(u?.url) && !hasPhoneSegment(u.url)) row.urls.push({ url: u.url, title: String(u.title ?? '').slice(0, 120), responses: num(u.responses) ?? 0 });
    }
    for (const m of d.by_model ?? []) {
      row.byModel[m.model_id] = (row.byModel[m.model_id] ?? 0) + (num(m.responses) ?? 0);
      modelAnswers.set(m.model_id, Math.max(modelAnswers.get(m.model_id) ?? 0, num(m.answers) ?? 0));
    }
    domainMap.set(domain, row);
  }
  const allDomains = [...domainMap.values()].sort((a, b) => b.responses - a.responses);

  // 모델별 최다 출처는 블록용 15개로 자르기 전 전체 도메인에서 고른다.
  const cited = new Map((Array.isArray(cit?.answers) ? cit.answers : []).map((a) => [a.model_id, num(a.cited_answers) ?? 0]));
  const models = [...modelAnswers].map(([modelId, answers]) => {
    const top = allDomains
      .map((d) => [d.domain, d.byModel[modelId] ?? 0])
      .sort((a, b) => b[1] - a[1])[0];
    return {
      modelId,
      collection: modelInfo.get(modelId)?.collection ?? null,
      answers,
      citedAnswers: cited.get(modelId) ?? null,
      topDomain: top?.[1] ? top[0] : null,
      topDomainResponses: top?.[1] ?? 0,
    };
  });
  const summed = (Array.isArray(cit?.answers) ? cit.answers : []).reduce((s, a) => s + (num(a?.cited_answers) ?? 0), 0);
  const totalAnswers = summed || models.reduce((s, m) => s + m.answers, 0) || null;

  // 지표는 자르기 전 전체 도메인으로 계산한다.
  const full = { entities, links, domains: allDomains, totalAnswers, models };
  const metrics = computeCategoryMetrics(full, { curated });

  // 젠가 블록(graph link 도메인)을 먼저 담고 남는 자리를 인용 상위로 채운다.
  const linkTotal = new Map();
  for (const l of links) linkTotal.set(l.domain, (linkTotal.get(l.domain) ?? 0) + l.answers);
  const names = [...new Set([...[...linkTotal].sort((a, b) => b[1] - a[1]).map(([d]) => d), ...allDomains.map((d) => d.domain)])].slice(0, TOP_DOMAINS);
  const domains = names.map((name) => {
    const d = domainMap.get(name) ?? { domain: name, type: 'other', responses: 0, urls: [], byModel: {} };
    return { ...d, urls: d.urls.sort((a, b) => b.responses - a.responses).slice(0, URLS_PER_DOMAIN) };
  });
  const shown = new Set(names);

  for (const e of entities) {
    e.selfDomains = links
      .filter((l) => l.entityId === e.id)
      .map((l) => ({ domain: l.domain, answers: l.answers, ...judgeSelfDomain(e, l.domain, curated) }))
      .filter((s) => s.isSelfDomain)
      .map(({ domain, answers, matchRule }) => ({ domain, answers, matchRule }));
  }

  return {
    ...info,
    weekStart: cit?.week_start ?? null,
    totalAnswers,
    entities,
    links: links.filter((l) => shown.has(l.domain)),
    domains,
    models,
    metrics,
  };
}

// ---------- URL 점검 (API 키를 보내지 않는다) ----------

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) PRIVATE.addSubnet(net, bits, 'ipv4');

// IPv6 는 전역 유니캐스트(2000::/3)만 허용한다. 6to4 는 내부 IPv4 를 감쌀 수 있어 막는다.
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6');

export function isPublicAddress(ip) {
  const family = isIP(ip);
  if (family === 4) return !PRIVATE.check(ip, 'ipv4');
  return family === 6 && GLOBAL_V6.check(ip, 'ipv6') && !ip.startsWith('2002:');
}

// 연결에 쓰는 주소를 직접 검사해 DNS 재바인딩을 막는다.
function safeLookup(hostname, options, callback) {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) {
      return callback(Object.assign(new Error('private address'), { code: 'EPRIVATE' }));
    }
    return options.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family);
  });
}

export function classifyStatus(status) {
  if (status >= 200 && status < 300) return 'ok';
  if (status >= 300 && status < 400) return 'redirect';
  if (status === 404 || status === 410) return 'dead_link';
  if (status === 403 || status === 429) return 'bot_blocked';
  return 'timeout_or_error';
}

function checkUrl(value) {
  return new Promise((resolve) => {
    const done = (result, status = null) => resolve({ result, status });
    try {
      const url = new URL(value);
      const host = url.hostname.replace(/^\[|\]$/g, '');
      const lib = url.protocol === 'https:' ? https : url.protocol === 'http:' ? http : null;
      if (!lib || url.username || url.port || (isIP(host) && !isPublicAddress(host))) return done('skipped');
      const req = lib.request(url, {
        method: 'HEAD',
        lookup: safeLookup,
        agent: false,
        signal: AbortSignal.timeout(6000),
        headers: { 'User-Agent': 'source-jenga-linkcheck/1.0' },
      });
      req.on('response', (res) => {
        res.resume();
        done(classifyStatus(res.statusCode), res.statusCode);
      });
      req.on('error', (err) => done(err.code === 'EPRIVATE' ? 'skipped' : 'timeout_or_error'));
      req.end();
    } catch {
      done('timeout_or_error');
    }
  });
}

async function checkTopUrls(categories, limit, cacheUrl, offline) {
  const weight = new Map();
  for (const c of categories) for (const d of c.domains) for (const u of d.urls) weight.set(u.url, (weight.get(u.url) ?? 0) + u.responses);
  const targets = [...weight].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([u]) => u);
  const cache = (await readJson(cacheUrl)) ?? {};

  if (!offline) {
    const queue = targets.filter((u) => !cache[u]);
    console.log(`인용 URL 점검 ${queue.length}개`);
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        for (let url = queue.shift(); url; url = queue.shift()) {
          cache[url] = { ...(await checkUrl(url)), checkedAt: new Date().toISOString() };
        }
      }),
    );
    await writeJson(cacheUrl, cache);
  }

  const summary = {};
  const results = targets.filter((u) => cache[u]).map((url) => ({ url, ...cache[url] }));
  for (const r of results) summary[r.result] = (summary[r.result] ?? 0) + 1;
  for (const c of categories) for (const d of c.domains) for (const u of d.urls) u.check = cache[u.url]?.result ?? null;
  return { checked: results.length, summary, results };
}

// ---------- 스냅샷 ----------

function summarize(categories) {
  const flips = categories.map((c) => ({ c, flips: findSingleDropFlips(c.entities, c.links) }));
  const ratios = categories.map((c) => c.metrics.topDomain?.ratio).filter((v) => v !== undefined).sort((a, b) => a - b);
  const mid = ratios.length >> 1;
  const sum = (group, field) => categories.reduce((s, c) => s + c.metrics.naverBlog[group][field], 0);
  const rate = (group) => (sum(group, 'answers') ? sum(group, 'responses') / sum(group, 'answers') : null);
  const soleFirst = (c) => c.entities.length >= 2 && c.entities[0].answers > c.entities[1].answers;
  return {
    categoryCount: categories.length,
    soleFirstCategories: categories.filter(soleFirst).length,
    singleDropFlipCategories: flips.filter((f) => f.flips.length).length,
    // 분자와 분모 모두 단독 1위 분야 안에서만 센다.
    selfDependentFirstCategories: categories.filter((c) => soleFirst(c) && c.metrics.selfDependency.dependsOnSelf).length,
    selfRemovalFlipCategories: categories.filter((c) => soleFirst(c) && c.metrics.selfDependency.flipsWithoutSelf).length,
    genrankCitedCategories: categories.filter((c) => c.metrics.genrankSelfCitation.cited).length,
    medianTopDomainRatio: ratios.length ? (ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2) : null,
    naverBlog: { searchRate: rate('search'), apiRate: rate('api') },
    topFlips: flips
      .filter((f) => f.flips.length)
      .map(({ c, flips: [f] }) => ({ key: c.key, name: c.name, ...f }))
      .sort((a, b) => b.margin - a.margin)
      .slice(0, 10),
  };
}

async function buildSnapshot({ meta, selected, dir, checkUrls, offline, limit }) {
  const curated = (await readJson(new URL('data/brand-domains.json', ROOT))) ?? {};
  const models = listOf(meta.models, 'models');
  const modelInfo = new Map(models.map((m) => [m.model_id, m]));
  const built = [];
  for (const info of selected) {
    const raw = await readJson(new URL(`${encodeURIComponent(info.key)}.json`, dir));
    if (raw?.citations && raw.graph && raw.rankings) built.push(buildCategory(info, raw, modelInfo, curated));
  }
  // 브랜드를 하나도 못 읽은 카테고리는 젠가를 만들 수 없다. 전부 그렇다면 응답 형식이 바뀐 것이다.
  const categories = built.filter((c) => c.entities.length);
  if (!categories.length) return null;
  if (categories.length < built.length) console.log(`브랜드 데이터가 없어 제외한 카테고리 ${built.length - categories.length}개`);
  if (categories.every((c) => c.entities.every((e) => e.previousRank === null))) {
    console.log('주의: previousRank 를 하나도 읽지 못했습니다. rankings 응답 필드명을 확인하세요.');
  }
  const urlCheck = await checkTopUrls(categories, checkUrls, new URL('_urlcheck.json', dir), offline);
  return {
    source: { name: 'GenRank', url: 'https://www.genrank.com' },
    weekStart: meta.week,
    methodologyVersion: meta.methodology,
    generatedAt: new Date().toISOString(),
    requestedLimit: limit,
    partial: built.length < selected.length,
    models: models.map((m) => ({ modelId: m.model_id, name: m.name, provider: m.provider, collection: m.collection })),
    summaryFacts: { ...summarize(categories), urlCheck: urlCheck.summary },
    urlCheck,
    categories,
  };
}

// ---------- 실행 ----------

async function latestCachedWeek() {
  try {
    const entries = await readdir(RAW, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(e.name)).map((e) => e.name).sort().at(-1) ?? null;
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function fromCache({ limit, checkUrls }) {
  const week = await latestCachedWeek();
  const dir = week && new URL(`${week}/`, RAW);
  const meta = dir && (await readJson(new URL('_meta.json', dir)));
  if (!meta) throw new Error('.cache/raw 에 재생성할 수집분이 없습니다.');
  const snapshot = await buildSnapshot({
    meta, dir, checkUrls, limit, offline: true, selected: selectCategories(meta.categories, limit),
  });
  if (!snapshot) throw new Error(`${week} 캐시에 완성된 카테고리가 없습니다.`);
  await writeJson(SNAPSHOT, snapshot);
  console.log(`캐시 ${week} → data/snapshot.json (${snapshot.categories.length}개 카테고리, API 호출 0회)`);
}

async function collect(options) {
  const { limit, force, checkUrls } = options;
  const previous = await readJson(SNAPSHOT);
  let client = null;
  let week = previous?.weekStart ?? null;
  let methodology = previous?.methodologyVersion ?? null;

  const writeStatus = (status, reason, categoryCount) =>
    writeJson(
      STATUS,
      {
        checkedAt: new Date().toISOString(),
        latestWeek: week,
        methodologyVersion: methodology,
        status,
        reason,
        categoryCount,
        apiCalls: client?.state.calls ?? 0,
      },
      2,
    );

  const errors = [];
  let stopped = null;
  let meta = null;
  let dir = null;
  let selected = [];

  try {
    const key = await loadKey();
    if (!key) throw new Stop('GENRANK_API_KEY 가 없습니다 (.env.local 또는 환경변수)');
    client = makeClient(key);

    ({ week, methodology } = latestRun(await client.get('/runs?language=ko&scope=national&weeks=4')));
    const upToDate = previous?.weekStart === week && !previous.partial && previous.requestedLimit >= limit;
    if (upToDate && !force) {
      console.log('이미 최신 측정 주입니다');
      await writeStatus('up_to_date', null, previous.categories.length);
      return;
    }

    dir = new URL(`${week}/`, RAW);
    const models = await client.get('/models?language=ko&scope=national');
    const categories = await client.get('/categories?language=ko');
    meta = { week, methodology, models, categories };
    await writeJson(new URL('_meta.json', dir), meta);
    selected = selectCategories(categories, limit);
    if (force) await writeJson(new URL('_urlcheck.json', dir), {});

    let failStreak = 0;
    for (const [i, category] of selected.entries()) {
      const file = new URL(`${encodeURIComponent(category.key)}.json`, dir);
      const raw = (!force && (await readJson(file))) || {};
      const base = `/categories/${encodeURIComponent(category.key)}`;
      const endpoints = {
        citations: `${base}/citations?language=ko&limit=30&urls=3`,
        graph: `${base}/graph?language=ko&nodes=30&min_answers=2&domains=15`,
        rankings: `${base}/rankings?language=ko&limit=30`,
      };
      console.log(`[${i + 1}/${selected.length}] ${category.name}`);
      for (const [name, path] of Object.entries(endpoints)) {
        if (raw[name]) continue;
        try {
          raw[name] = await client.get(path);
          await writeJson(file, raw);
          failStreak = 0;
        } catch (err) {
          if (err instanceof Stop) throw err;
          errors.push(err.message);
          failStreak += 1;
          if (failStreak >= 3) throw new Stop('연속 3회 요청 실패');
        }
      }
    }
  } catch (err) {
    stopped = err.message;
  }

  const snapshot = meta && (await buildSnapshot({ meta, dir, selected, checkUrls, limit, offline: false }));
  const problem = stopped ?? (errors.length ? `요청 오류 ${errors.length}건: ${errors[0]}` : null);
  // 중간에 끊긴 수집분이 더 온전한 기존 스냅샷을 덮지 않게 한다. 원시 응답은 캐시에 남아 이어받는다.
  const keepPrevious = snapshot?.partial && previous && previous.categories.length > snapshot.categories.length;
  if (snapshot && !keepPrevious) await writeJson(SNAPSHOT, snapshot);
  const count = (keepPrevious ? previous : (snapshot ?? previous))?.categories.length ?? 0;
  const status = !problem && snapshot && !snapshot.partial ? 'ok' : snapshot ? 'partial' : 'error';
  await writeStatus(status, problem ?? (snapshot ? null : '수집된 카테고리 없음'), count);

  console.log(`상태 ${status}, 스냅샷 ${count}개 카테고리, API 호출 ${client?.state.calls ?? 0}회`);
  if (problem) console.log(`사유: ${problem}`);
  if (status !== 'ok') process.exitCode = 1;
}

async function main() {
  const options = readArgs();
  await (options.fromCache ? fromCache(options) : collect(options));
}

if (import.meta.main ?? process.argv[1]?.endsWith('refresh.mjs')) {
  main().catch((err) => {
    console.error(`실행 실패: ${err.message}`);
    process.exitCode = 1;
  });
}
