// 출처 젠가 Go/No-Go 실측.
// 사용: npm run probe -- [--limit 25] [--check-urls]
// 응답 필드명은 문서로 확인하지 못해 후보를 여러 개 둔다. 못 읽은 데이터는 "판정 불가"로 세고,
// 리포트의 schema 항목에 실제 키를 남긴다.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const BASE = 'https://www.genrank.com/api/v2';
const ROOT = new URL('../', import.meta.url);
const SELF_DOMAIN = 'genrank.com';
const DELAY_MS = 250;
const MAX_URL_CHECKS = 30;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 인자·키 ----------

function readArgs() {
  const { values } = parseArgs({
    options: {
      limit: { type: 'string', default: '25' },
      'check-urls': { type: 'boolean', default: false },
    },
  });
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit 은 1 이상의 정수여야 합니다.');
  return { limit, checkUrls: values['check-urls'] };
}

async function loadKey() {
  let key = process.env.GENRANK_API_KEY?.trim();
  if (!key) {
    try {
      const text = await readFile(new URL('.env.local', ROOT), 'utf8');
      const match = text.match(/^\s*(?:export\s+)?GENRANK_API_KEY\s*=\s*(.*?)\s*$/m);
      key = match?.[1].replace(/^(['"])(.*)\1$/, '$2');
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`.env.local 읽기 실패 (${err.code})`);
    }
  }
  // 헤더에 못 넣는 문자가 있으면 fetch 오류 메시지에 키가 찍힐 수 있어 미리 거른다.
  if (!key || key === 'grk_your_key_here' || !/^[\x21-\x7e]+$/.test(key)) return null;
  return key;
}

// ---------- API ----------

class StopProbe extends Error {}

function makeClient(key) {
  const state = { calls: 0, quotaRemaining: null, rateRemaining: null };

  async function get(path) {
    if (state.quotaRemaining !== null && Number(state.quotaRemaining) <= 0) {
      throw new StopProbe('일일/월 한도 소진 (X-Quota-Remaining=0)');
    }
    // 분당 한도를 다 쓴 경우(일요일 분당 10회)는 429를 맞기 전에 한 창을 기다린다.
    if (state.rateRemaining !== null && Number(state.rateRemaining) <= 0) {
      console.log('  분당 한도 소진, 61초 대기');
      await sleep(61_000);
    } else if (state.calls > 0) {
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
    state.rateRemaining = res.headers.get('x-ratelimit-remaining');

    if (res.status === 429) {
      const retry = res.headers.get('retry-after');
      throw new StopProbe(`429 한도 초과${retry ? ` (Retry-After: ${retry})` : ''}`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new StopProbe(`${res.status} 인증/접근 거부 (키 확인, 데이터센터 IP는 403 가능)`);
    }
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

const pick = (obj, names) => {
  for (const n of names) if (obj?.[n] !== undefined && obj[n] !== null) return obj[n];
  return undefined;
};
const num = (v) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const unwrap = (body) => body?.data ?? body;
const list = (body, ...names) => {
  const root = unwrap(body);
  if (Array.isArray(root)) return root;
  return pick(root, [...names, 'items', 'results']) ?? [];
};

const ANSWERS = ['responses', 'answers', 'answer_count', 'answers_count', 'count', 'cited_answers'];
const DOMAIN = ['domain', 'host', 'name', 'key', 'id'];

const normDomain = (v) => String(v ?? '').trim().toLowerCase().replace(/^www\./, '');
const isSelf = (d) => d === SELF_DOMAIN || d.endsWith(`.${SELF_DOMAIN}`);

// 문자열/숫자 참조와 객체 참조를 모두 받는다.
const refValue = (ref, names) => (typeof ref === 'object' && ref !== null ? pick(ref, names) : ref);

const shape = (items) => ({
  length: Array.isArray(items) ? items.length : null,
  keys: Array.isArray(items) && items[0] ? Object.keys(items[0]) : [],
  example: Array.isArray(items) ? (items[0] ?? null) : null,
});

function parseGraph(body) {
  const root = unwrap(body);
  const sources = root?.sources ?? root?.graph?.sources;
  const rawNodes = root?.nodes ?? [];
  const rawEntities = sources?.entities ?? [];
  const rawLinks = sources?.links ?? [];

  const nodeAnswers = new Map();
  for (const n of rawNodes) {
    const a = num(pick(n, ANSWERS));
    if (a === null) continue;
    for (const f of ['id', 'key', 'slug']) if (n[f] !== undefined && n[f] !== null) nodeAnswers.set(String(n[f]), a);
  }

  const entities = [];
  const alias = new Map();
  for (const e of rawEntities) {
    const answers = num(pick(e, ANSWERS)) ?? nodeAnswers.get(String(e.id ?? '')) ?? nodeAnswers.get(String(e.slug ?? '')) ?? null;
    if (answers === null) continue;
    const entity = { name: String(pick(e, ['name', 'label', 'brand', 'key', 'slug', 'id'])), rank: num(e.rank), answers };
    entities.push(entity);
    for (const f of ['id', 'key', 'entity_id', 'entity_key', 'slug', 'name', 'label']) {
      if (e[f] !== undefined && e[f] !== null) alias.set(String(e[f]), entity);
    }
  }

  const links = new Map(); // domain -> Map(entity -> answers)
  let unmatched = 0;
  for (const l of rawLinks) {
    const ref = pick(l, ['entity', 'entity_id', 'entity_key', 'brand', 'source', 'from']);
    const entity = alias.get(String(refValue(ref, ['id', 'key', 'slug', 'name'])));
    const domain = normDomain(refValue(pick(l, ['domain', 'target', 'to', 'host']), DOMAIN));
    const answers = num(pick(l, [...ANSWERS, 'weight', 'value']));
    if (!entity || !domain || answers === null) {
      unmatched += 1;
      continue;
    }
    if (!links.has(domain)) links.set(domain, new Map());
    links.get(domain).set(entity, (links.get(domain).get(entity) ?? 0) + answers);
  }

  return {
    entities,
    links,
    unmatched,
    schema: {
      rootKeys: Object.keys(root ?? {}),
      sourcesKeys: Object.keys(sources ?? {}),
      entity: shape(rawEntities),
      link: shape(rawLinks),
    },
  };
}

// 도메인 하나를 뺐을 때 1위가 "단독으로" 바뀌는 경우만 뒤집힘으로 센다.
// 그 도메인이 붙은 답변을 통째로 빼는 계산이라 뒤집힘의 상한치에 가깝다.
function simulate(graph) {
  const ranked = [...graph.entities].sort((a, b) => b.answers - a.answers);
  if (ranked.length < 2 || graph.links.size === 0) return { status: 'unparsed', flips: [] };
  if (ranked[0].answers === ranked[1].answers) return { status: 'tied', flips: [] };

  const [first] = ranked;
  const flips = [];
  for (const [domain, byEntity] of graph.links) {
    const after = ranked
      .map((e) => ({ entity: e, left: e.answers - (byEntity.get(e) ?? 0) }))
      .sort((a, b) => b.left - a.left);
    const winner = after[0];
    const firstLeft = first.answers - (byEntity.get(first) ?? 0);
    if (winner.entity === first || winner.left <= firstLeft) continue;
    flips.push({
      domain,
      from: first.name,
      fromBefore: first.answers,
      fromAfter: firstLeft,
      to: winner.entity.name,
      toBefore: winner.entity.answers,
      toAfter: winner.left,
      margin: winner.left - firstLeft,
    });
  }
  flips.sort((a, b) => b.margin - a.margin);
  return { status: 'ok', flips };
}

function parseCitations(body) {
  const root = unwrap(body);
  const raw = root?.domains ?? root?.citations?.domains ?? [];
  const domains = raw
    .map((d) => ({
      domain: normDomain(pick(d, DOMAIN)),
      answers: num(pick(d, ANSWERS)),
      share: num(pick(d, ['share', 'answer_share', 'rate', 'ratio'])),
      type: String(pick(d, ['type', 'domain_type', 'category']) ?? 'unknown'),
    }))
    .filter((d) => d.domain)
    .sort((a, b) => (b.answers ?? b.share ?? 0) - (a.answers ?? a.share ?? 0));
  const answerRows = Array.isArray(root?.answers) ? root.answers : [];
  const citedSum = answerRows.reduce((s, a) => s + (num(a?.cited_answers) ?? 0), 0);
  const total =
    (citedSum > 0 ? citedSum : null) ??
    num(
      pick(root, ['total_answers', 'answers_total', 'answer_count', 'answers']) ??
        pick(root?.totals, ['answers', 'total_answers']),
    );
  return {
    domains,
    total,
    schema: { rootKeys: Object.keys(root ?? {}), domain: shape(raw) },
  };
}

// 분모가 무엇인지(basis)를 함께 남긴다. domain_sum 은 상위 30개 도메인 합이라 서로 비교할 때 주의.
function concentration({ domains, total }) {
  const top = domains[0];
  if (!top) return null;
  if (total && top.answers !== null) {
    return { domain: top.domain, ratio: top.answers / total, basis: 'total_answers', answers: top.answers, total };
  }
  if (top.share !== null) {
    const percent = domains.some((d) => d.share > 1);
    return { domain: top.domain, ratio: percent ? top.share / 100 : top.share, basis: 'api_share', answers: top.answers };
  }
  const sum = domains.reduce((s, d) => s + (d.answers ?? 0), 0);
  if (!sum) return null;
  return { domain: top.domain, ratio: top.answers / sum, basis: 'domain_sum', answers: top.answers, total: sum };
}

function collectUrls(node, out) {
  if (Array.isArray(node)) {
    for (const item of node) {
      if (typeof item === 'string') addUrl(out, item, 0);
      else collectUrls(item, out);
    }
  } else if (node && typeof node === 'object') {
    if (typeof node.url === 'string') addUrl(out, node.url, num(pick(node, ANSWERS)) ?? 0);
    for (const value of Object.values(node)) if (typeof value === 'object') collectUrls(value, out);
  }
}

function addUrl(out, value, answers) {
  if (/^https?:\/\//i.test(value)) out.set(value, (out.get(value) ?? 0) + answers);
}

// ---------- 카테고리 선정 ----------

function selectCategories(body, limit) {
  const all = list(body, 'categories');
  const parentKeys = new Set(all.map((c) => c?.parent_key).filter(Boolean));
  const eligible = all
    .map((c) => ({
      key: pick(c, ['key', 'slug', 'id']),
      name: String(pick(c, ['name_ko', 'name', 'label', 'title', 'key']) ?? ''),
      level: num(c?.level) ?? 0,
      isLeaf: !parentKeys.has(c?.key),
      parent: String(pick(c, ['parent_key', 'parent']) ?? 'root'),
      questions: num(pick(c, ['questions', 'question_count', 'questions_count'])),
      brands: num(pick(c, ['brands', 'brand_count', 'brands_count'])),
    }))
    .filter((c) => c.key !== undefined && c.level >= 2 && c.isLeaf && c.questions >= 5 && c.brands >= 10);

  const groups = new Map();
  for (const c of eligible.sort((a, b) => b.questions - a.questions || b.brands - a.brands)) {
    if (!groups.has(c.parent)) groups.set(c.parent, []);
    groups.get(c.parent).push(c);
  }
  // 상위 분야를 돌아가며 하나씩 뽑는다.
  const picked = [];
  const queues = [...groups.values()];
  for (let i = 0; picked.length < limit && queues.some((q) => q[i]); i += 1) {
    for (const q of queues) if (q[i] && picked.length < limit) picked.push(q[i]);
  }
  return { picked, total: all.length, eligible: eligible.length, schema: shape(all) };
}

// ---------- URL 점검 (API 키를 보내지 않는다) ----------

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;

async function checkUrl(url) {
  try {
    if (PRIVATE_HOST.test(new URL(url).hostname)) return { url, bucket: 'skipped' };
    const res = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(4000) });
    return { url, status: res.status, bucket: `${Math.floor(res.status / 100)}xx` };
  } catch (err) {
    return { url, bucket: err.name === 'TimeoutError' ? 'timeout' : 'error' };
  }
}

// ---------- 집계·출력 ----------

function analyze(results) {
  const flipCases = [];
  const status = { ok: 0, tied: 0, unparsed: 0 };
  let flippedCategories = 0;
  let unmatchedLinks = 0;
  const top = [];
  const types = {};
  const self = { categories: [], answers: 0, flipped: [], notInGraph: [] };

  for (const r of results) {
    let sim = null;
    if (r.graph) {
      sim = simulate(r.graph);
      status[sim.status] += 1;
      unmatchedLinks += r.graph.unmatched;
      if (sim.flips.length) {
        flippedCategories += 1;
        flipCases.push({ category: r.name, ...sim.flips[0] });
      }
    }

    const c = r.citations ? concentration(r.citations) : null;
    if (c) top.push({ category: r.name, ...c });

    for (const d of r.citations?.domains ?? []) {
      types[d.type] ??= { answers: 0, domains: 0 };
      types[d.type].answers += d.answers ?? 0;
      types[d.type].domains += 1;
    }

    const cited = (r.citations?.domains ?? []).filter((d) => isSelf(d.domain));
    const graphDomains = [...(r.graph?.links.keys() ?? [])].filter(isSelf);
    if (cited.length || graphDomains.length) {
      self.categories.push(r.name);
      self.answers += cited.reduce((s, d) => s + (d.answers ?? 0), 0);
      if (!graphDomains.length || sim?.status !== 'ok') self.notInGraph.push(r.name);
      else if (sim.flips.some((f) => isSelf(f.domain))) self.flipped.push(r.name);
    }
  }

  return {
    flips: {
      judged: status.ok,
      tiedFirst: status.tied,
      unparsed: status.unparsed,
      unmatchedLinks,
      flippedCategories,
      top10: flipCases.sort((a, b) => b.margin - a.margin).slice(0, 10),
    },
    concentrationTop10: top.sort((a, b) => b.ratio - a.ratio).slice(0, 10),
    selfCitation: {
      categoryCount: self.categories.length,
      answers: self.answers,
      categories: self.categories,
      flippedOnRemoval: self.flipped,
      notJudged: self.notInGraph,
    },
    domainTypes: types,
  };
}

function print(report) {
  const { flips, concentrationTop10, selfCitation, domainTypes } = report.analysis;
  console.log(`\n=== 출처 젠가 실측 ===`);
  console.log(`API 호출 ${report.api.calls}회, 남은 한도 ${report.api.quotaRemaining ?? '?'}`);
  console.log(`카테고리: 선정 ${report.selection.picked} / 조건 충족 ${report.selection.eligible} / 전체 ${report.selection.total}`);
  if (report.stopped) console.log(`중단: ${report.stopped} (아래는 부분 결과)`);
  if (report.errors.length) console.log(`요청 오류 ${report.errors.length}건 (리포트 errors 참고)`);

  console.log(`\n1) 출처 1개 제거 시 1위 뒤집힘: ${flips.flippedCategories} / 판정 ${flips.judged}`);
  console.log(`   공동 1위 ${flips.tiedFirst}, 판정 불가 ${flips.unparsed}, 연결 못 한 link ${flips.unmatchedLinks}`);
  for (const f of flips.top10) {
    console.log(`   - ${f.category}: ${f.domain} 제거 → ${f.from} ${f.fromBefore}→${f.fromAfter}, ${f.to} ${f.toBefore}→${f.toAfter}`);
  }
  if (flips.unparsed) console.log('   ※ 판정 불가가 있으면 .cache/probe-report.json 의 schema 로 필드명을 확인하세요.');

  console.log('\n2) 단일 도메인 의존도 TOP 10');
  for (const t of concentrationTop10) {
    console.log(`   - ${t.category}: ${t.domain} ${(t.ratio * 100).toFixed(1)}% (${t.basis})`);
  }
  if (!concentrationTop10.length) console.log('   판정 불가 (citations.domains 를 읽지 못함)');

  console.log(`\n3) ${SELF_DOMAIN} 자체 인용: ${selfCitation.categoryCount}개 카테고리, 인용 답변 ${selfCitation.answers}`);
  console.log(`   제거 시 1위 변동 ${selfCitation.flippedOnRemoval.length}, 판정 못 함 ${selfCitation.notJudged.length}`);

  console.log('\n4) 도메인 유형 분포 (답변 수 / 도메인 등장 수)');
  for (const [type, v] of Object.entries(domainTypes).sort((a, b) => b[1].answers - a[1].answers)) {
    console.log(`   - ${type}: ${v.answers} / ${v.domains}`);
  }

  if (report.urlCheck) {
    console.log(`\n5) 인용 URL HEAD 점검 (${report.urlCheck.results.length}개)`);
    console.log(`   ${Object.entries(report.urlCheck.summary).map(([k, v]) => `${k}=${v}`).join(', ') || '수집된 URL 없음'}`);
  }
}

async function main() {
  const { limit, checkUrls } = readArgs();
  const key = await loadKey();
  if (!key) {
    console.log('GENRANK_API_KEY 가 없습니다. source-jenga/.env.local 에 GENRANK_API_KEY=... 를 넣거나 환경변수로 지정하세요.');
    process.exitCode = 1;
    return;
  }

  const { get, state } = makeClient(key);
  const results = [];
  const errors = [];
  const meta = {};
  const schema = {};
  const urls = new Map();
  let selection = { picked: [], total: 0, eligible: 0 };
  let stopped = null;
  let failStreak = 0;

  const attempt = async (path, handle) => {
    try {
      handle(await get(path));
      failStreak = 0;
    } catch (err) {
      if (err instanceof StopProbe) throw err;
      errors.push(err.message);
      failStreak += 1;
      if (failStreak >= 3) throw new StopProbe('연속 3회 요청 실패');
    }
  };

  try {
    await attempt('/runs?language=ko&scope=national&weeks=4', (b) => (meta.runs = b));
    await attempt('/models?language=ko&scope=national', (b) => (meta.models = b));
    await attempt('/categories?language=ko', (b) => {
      selection = selectCategories(b, limit);
      schema.category = selection.schema;
    });

    for (const [i, category] of selection.picked.entries()) {
      console.log(`[${i + 1}/${selection.picked.length}] ${category.name}`);
      const row = { key: category.key, name: category.name, parent: category.parent };
      results.push(row);
      const base = `/categories/${encodeURIComponent(category.key)}`;
      await attempt(`${base}/citations?language=ko&limit=30&urls=3`, (b) => {
        row.citations = parseCitations(b);
        schema.citations ??= row.citations.schema;
        collectUrls(unwrap(b), urls);
      });
      await attempt(`${base}/graph?language=ko&nodes=30&min_answers=2&domains=15`, (b) => {
        row.graph = parseGraph(b);
        schema.graph ??= row.graph.schema;
      });
    }
  } catch (err) {
    if (!(err instanceof StopProbe)) throw err;
    stopped = err.message;
  }

  let urlCheck = null;
  if (checkUrls) {
    const targets = [...urls].sort((a, b) => b[1] - a[1]).slice(0, MAX_URL_CHECKS);
    const checked = [];
    for (const [url] of targets) {
      checked.push(await checkUrl(url));
      await sleep(DELAY_MS);
    }
    const summary = {};
    for (const c of checked) summary[c.bucket] = (summary[c.bucket] ?? 0) + 1;
    urlCheck = { summary, results: checked };
  }

  const report = {
    generatedAt: new Date().toISOString(),
    options: { limit, checkUrls },
    api: state,
    stopped,
    errors,
    selection: { picked: selection.picked.length, eligible: selection.eligible, total: selection.total },
    analysis: analyze(results),
    urlCheck,
    meta,
    schema,
  };

  await mkdir(new URL('.cache/', ROOT), { recursive: true });
  const out = new URL('.cache/probe-report.json', ROOT);
  await writeFile(out, JSON.stringify(report, null, 2));
  print(report);
  console.log(`\n저장: ${fileURLToPath(out)}`);

  if (!results.some((r) => r.citations || r.graph)) {
    console.log('분석한 카테고리가 없습니다. errors 와 schema.category 를 확인하세요.');
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`실행 실패: ${err.message}`);
  process.exitCode = 1;
});
