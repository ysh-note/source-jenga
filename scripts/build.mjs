// data/snapshot.json + data/status.json → dist/ 정적 사이트.
// 사용: npm run build. 절대 주소는 SITE_URL (없으면 Vercel 운영 도메인) 을 쓴다.
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { findSingleDropFlips } from '../lib/jenga.mjs';
import * as R from '../lib/render.mjs';

const ROOT = new URL('../', import.meta.url);
const DIST = new URL('dist/', ROOT);

const readJson = async (path) => JSON.parse(await readFile(new URL(path, ROOT), 'utf8'));

async function write(path, text) {
  // 한글·공백 파일 이름이 URL 로 해석되지 않게 조각마다 인코딩한다.
  const url = new URL(path.split('/').map(encodeURIComponent).join('/'), DIST);
  await mkdir(new URL('./', url), { recursive: true });
  await writeFile(url, text);
}

/** 대소문자만 다른 이름은 macOS 에서 같은 파일이 되므로 번호를 붙인다. 긴 한글은 255바이트 제한에 맞춘다. */
function segmenter() {
  const used = new Set();
  return (value) => {
    let base = R.pathSegment(value);
    while (Buffer.byteLength(base) > 200) base = base.slice(0, -1);
    let seg = base;
    for (let i = 2; used.has(seg.toLowerCase()); i += 1) seg = `${base}-${i}`;
    used.add(seg.toLowerCase());
    return seg;
  };
}

/** 같은 이름이 둘 이상이면 제목이 겹치지 않게 구분자를 붙인다. */
function disambiguate(items, id) {
  const count = new Map();
  for (const x of items) count.set(x.name, (count.get(x.name) ?? 0) + 1);
  for (const x of items) if (count.get(x.name) > 1) x.titleSuffix = ` (${id(x)})`;
}

function prepare(snapshot) {
  const modelNames = new Map((snapshot.models ?? []).map((m) => [m.modelId, m.name]));
  const catSeg = segmenter();
  const categories = snapshot.categories
    .filter((c) => c.entities?.length)
    .map((c) => ({ ...c, seg: catSeg(c.key), flip: findSingleDropFlips(c.entities, c.links)[0] ?? null }));
  disambiguate(categories, (c) => c.key);

  // 화면 배지에 쓸 HTTP 응답 코드를 실측 결과에서 주소별로 붙인다.
  const codes = new Map((snapshot.urlCheck?.results ?? []).map((r) => [r.url, r.status]));
  for (const c of categories) for (const d of c.domains) for (const u of d.urls) u.status = codes.get(u.url) ?? null;

  // 브랜드: 어느 분야든 5위 안이거나 2개 이상 분야에 나온 곳.
  const brandMap = new Map();
  for (const cat of categories) {
    cat.entities.forEach((entity, i) => {
      const b = brandMap.get(entity.slug) ?? { slug: entity.slug, name: entity.name, appearances: [], top: false };
      if (!b.appearances.some((a) => a.cat === cat)) b.appearances.push({ cat, entity });
      b.top ||= i < 5;
      brandMap.set(entity.slug, b);
    });
  }
  const brandSeg = segmenter();
  const brands = [...brandMap.values()].filter((b) => b.top || b.appearances.length > 1);
  for (const b of brands) b.seg = brandSeg(b.slug);
  disambiguate(brands, (b) => b.slug);

  // 출처: 2개 이상 분야에 나오거나, 하나만 빼도 1위를 뒤집는 도메인.
  const domainCats = new Map();
  const flippers = new Set();
  for (const cat of categories) {
    for (const d of new Set([...cat.domains.map((x) => x.domain), ...cat.links.map((l) => l.domain)])) {
      if (!domainCats.has(d)) domainCats.set(d, []);
      domainCats.get(d).push(cat);
    }
    for (const f of findSingleDropFlips(cat.entities, cat.links)) flippers.add(f.domain);
  }
  const sourceSeg = segmenter();
  const sources = [...domainCats]
    .filter(([domain, list]) => list.length > 1 || flippers.has(domain))
    .map(([domain, appearances]) => ({ domain, appearances, seg: sourceSeg(domain) }));
  const sourceSegments = new Map(sources.map((s) => [s.domain, s.seg]));

  const brandSegments = new Map(brands.map((b) => [b.slug, b.seg]));
  for (const cat of categories) {
    cat.slim = {
      key: cat.key,
      name: cat.name,
      flip: cat.flip,
      entities: cat.entities.map(({ id, slug, name, answers, rank, selfDomains }) => ({
        id, slug, name, answers, rank, selfDomains, seg: brandSegments.get(slug) ?? null,
      })),
      links: cat.links,
      domains: cat.domains.map(({ domain, responses, urls, byModel }) => ({ domain, responses, urls, byModel, seg: sourceSegments.get(domain) ?? null })),
      models: (cat.models ?? []).map((m) => ({ ...m, name: modelNames.get(m.modelId) ?? m.modelId })),
      naverBlog: cat.metrics?.naverBlog ?? null,
    };
  }
  return { categories, brands, sources, sourceSegments };
}

const FEATURED = [
  // 4주 답변 1위와 GenRank 공식 1위가 일치하고, 블록 하나로 1위가 뒤집히는 분야만 둔다.
  { match: (c) => c.key === 'services-realestate-property-management', label: '부동산 관리업체', situation: '부동산 관리업체 계약 직전' },
  { match: (c) => c.name === '조경 및 정원관리 업체', label: '조경', situation: '조경 업체 계약 직전' },
  { match: (c) => c.name === '동물병원', label: '동물병원', situation: '동물병원 예약 직전' },
  { match: (c) => c.name === '신용카드', label: '신용카드', situation: '신용카드 신청 직전' },
];

/** 정해 둔 4곳을 먼저 쓰고, 없으면 뒤집힘이 큰 분야로 채운다. */
function featured(categories, topFlips) {
  const list = FEATURED.map((f) => {
    const cat = categories.find(f.match);
    return cat && { cat, label: f.label, situation: f.situation };
  }).filter(Boolean);
  const rest = [...(topFlips ?? []).map((f) => categories.find((c) => c.key === f.key)), ...categories];
  for (const cat of rest) {
    if (list.length >= Math.min(4, categories.length)) break;
    if (cat && !list.some((x) => x.cat === cat)) list.push({ cat, label: cat.name, situation: `${cat.name} 선택 직전` });
  }
  return list;
}

export async function build() {
  const snapshot = await readJson('data/snapshot.json');
  const status = await readJson('data/status.json').catch(() => null);
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const origin = (process.env.SITE_URL || (vercel ? `https://${vercel}` : 'https://source-jenga.vercel.app')).replace(/\/+$/, '');

  const { categories, brands, sources, sourceSegments } = prepare(snapshot);
  const week = snapshot.weekStart;
  const site = {
    week,
    status,
    origin,
    now: Date.now(),
    methodology: snapshot.methodologyVersion,
    facts: snapshot.summaryFacts,
    urlCheck: snapshot.urlCheck ?? { checked: 0, summary: {}, results: [] },
    categories,
    sourceSegments,
    featured: featured(categories, snapshot.summaryFacts?.topFlips),
  };

  await rm(DIST, { recursive: true, force: true });
  await mkdir(new URL('lib/', DIST), { recursive: true });
  await mkdir(new URL('data/', DIST), { recursive: true });

  const paths = ['/', '/how'];
  await write('index.html', R.renderHome(site));
  await write('how/index.html', R.renderHow(site));
  await write('404.html', R.render404(site));
  for (const c of categories) {
    await write(`c/${c.seg}/index.html`, R.renderCategory(site, c));
    paths.push(R.href('c', c.seg));
  }
  for (const b of brands) {
    await write(`e/${b.seg}/index.html`, R.renderEntity(site, b));
    paths.push(R.href('e', b.seg));
  }
  for (const s of sources) {
    await write(`s/${s.seg}/index.html`, R.renderSource(site, s));
    paths.push(R.href('s', s.seg));
  }

  const popular = [...categories].filter((c) => c.flip).sort((a, b) => b.flip.margin - a.flip.margin).slice(0, 5);
  await write(
    'data/index.json',
    JSON.stringify({
      week,
      categories: categories.map((c) => ({
        key: c.key,
        name: c.name,
        parentName: c.parentName,
        first: c.entities[0].name,
        firstRank: c.entities[0].rank ?? null,
        tied: c.entities.length > 1 && c.entities[0].answers === c.entities[1].answers,
        flips: Boolean(c.flip),
        href: R.href('c', c.seg),
      })),
      brands: brands.map((b) => ({ name: b.name, slug: b.slug, count: b.appearances.length, href: R.href('e', b.seg) })),
      popular: popular.map((c) => ({ name: c.name, href: R.href('c', c.seg) })),
    }),
  );
  await write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
  await write(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `<url><loc>${R.esc(origin + p)}</loc><lastmod>${R.esc(week)}</lastmod></url>`).join('\n')}\n</urlset>\n`,
  );
  for (const [from, to] of [
    ['public/style.css', 'style.css'],
    ['public/app.js', 'app.js'],
    ['lib/jenga.mjs', 'lib/jenga.mjs'],
    ['lib/self-domain.mjs', 'lib/self-domain.mjs'],
    ['lib/render.mjs', 'lib/render.mjs'],
  ]) await copyFile(new URL(from, ROOT), new URL(to, DIST));

  // 미리 만들어 둔 OG PNG (npm run og). 배포 환경에는 Chrome 이 없어도 된다.
  await cp(new URL('public/og/', ROOT), new URL('og/', DIST), { recursive: true }).catch((err) => {
    if (err.code !== 'ENOENT') throw err;
    console.warn('public/og 가 없습니다. npm run og 를 먼저 실행하세요.');
  });

  console.log(`dist/ 생성: 분야 ${categories.length}, 브랜드 ${brands.length}, 출처 ${sources.length}, ${week} 주`);
}

await build();
