import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { simulateJenga } from '../lib/jenga.mjs';
import { afterHtml, alarmIcs, checkBadge, statusNotice, esc, evidenceFor, leaderHtml, linkText, parseDrop, presetsHtml, rankingHtml, safeUrl, selfDomainsOf, towerHtml, towerSlots, verdictHtml } from '../lib/render.mjs';
import { resolveFile } from '../server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = `${root}dist/`;
const read = (path) => readFileSync(dist + path, 'utf8');
let pages;

before(() => {
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: root, stdio: 'pipe' });
  pages = readdirSync(dist, { recursive: true }).filter((f) => f.endsWith('.html'));
});

test('필수 산출물과 80개 분야 페이지가 있다', () => {
  for (const f of ['index.html', 'how/index.html', 'data/index.json', 'robots.txt', 'sitemap.xml', 'style.css', 'app.js', 'lib/jenga.mjs', 'lib/self-domain.mjs', 'lib/render.mjs']) {
    assert.ok(existsSync(dist + f), f);
  }
  const index = JSON.parse(read('data/index.json'));
  assert.equal(index.categories.length, 80);
  assert.equal(pages.filter((p) => p.startsWith('c/')).length, 80);
});

test('모든 페이지의 메타 태그가 있고 제목·설명이 겹치지 않는다', () => {
  const titles = new Set();
  const descriptions = new Set();
  for (const page of pages) {
    const html = read(page);
    for (const need of [/<title>[^<]+<\/title>/, /<meta name="description" content="[^"]+">/, /<link rel="canonical" href="https?:\/\//, /property="og:title"/, /property="og:description"/, /property="og:image" content="https?:\/\/[^"]+\/og\//]) {
      assert.match(html, need, page);
    }
    assert.doesNotMatch(html, /<meta[^>]+noindex/i, page);
    assert.doesNotMatch(html, /grk_[A-Za-z0-9]/, page);
    titles.add(html.match(/<title>([^<]+)/)[1]);
    descriptions.add(html.match(/name="description" content="([^"]+)/)[1]);
  }
  assert.equal(titles.size, pages.length);
  assert.equal(descriptions.size, pages.length);
});

test('모든 내부 링크(한글 포함)가 실제 파일로 이어진다', async () => {
  const links = new Set();
  for (const page of pages) {
    for (const [, path] of read(page).matchAll(/(?:href|src)="(\/[^"#?]*)/g)) links.add(path.replaceAll('&#39;', "'").replaceAll('&amp;', '&'));
  }
  for (const [, loc] of read('sitemap.xml').matchAll(/<loc>([^<]+)/g)) links.add(new URL(loc.replaceAll('&amp;', '&')).pathname);
  const missing = [];
  for (const link of links) if (!(await resolveFile(link, dist))) missing.push(link);
  assert.deepEqual(missing, []);
});

test('첫 HTML 만으로 핵심 내용과 출처 표기를 읽을 수 있다', () => {
  const home = read('index.html');
  for (const text of ['AI가 뽑은 1위, 출처 하나 빼도 버틸까?', '부동산 관리업체 계약 직전', 'pretendard@v1.3.9','GenRank 공식 1위', 'name="twitter:card" content="summary_large_image"', '<link rel="icon" href="data:image/svg+xml,','<div class="tower"', 'class="primary"', 'class="sources"', '주 측정 · 출처:', '감소 폭은 상한치입니다', 'https://www.genrank.com/ko-kr/c/services-realestate-property-management', 'https://www.genrank.com/ko-kr/e/', 'https://www.genrank.com/ko-kr/sources']) {
    assert.ok(home.includes(text), text);
  }
});

test('블록 유형을 구분하고 메인 버튼에 이유를 쓴다', () => {
  const blockOf = (html, domain) => html.match(new RegExp(`class="jenga-block ([^"]*)" data-toggle="${domain.replaceAll('.', '\\.')}"`))?.[1];
  const home = read('index.html');
  assert.equal(blockOf(home, 'houseman.co.kr'), 'block-self prime prime-flip');
  assert.equal(blockOf(home, 'blog.naver.com'), 'block-blog');
  assert.match(home, />1위 자사 houseman\.co\.kr 빼기<\/button>/);
  const cards = read('c/services-financial-creditcards/index.html');
  assert.equal(blockOf(cards, 'banksalad.com'), 'block-flip prime prime-flip');
  assert.equal(blockOf(cards, 'shinhancard.com'), 'block-self');
  assert.match(cards, />빼면 역전 · banksalad\.com 빼기<\/button>/);
  // 하나라도 뺐으면 다시 쌓기.
  const cat = snapshot.categories.find((c) => c.key === 'services-financial-creditcards');
  assert.match(presetsHtml(cat, new Set(['ajd.co.kr'])), /class="primary" data-reset>블록 다시 쌓기/);
});

test('탑은 2-3-2-3 열 칸이고 핵심 블록은 3층 오른쪽, 칩 대상은 탑에 있다', () => {
  for (const cat of snapshot.categories) {
    const html = towerHtml(cat);
    assert.deepEqual([...html.matchAll(/class="jenga-row cols-(\d)/g)].map((m) => m[1]), ['2', '3', '2', '3'], cat.key);
    const slots = towerSlots(cat);
    assert.equal(slots.length, 10);
    const names = slots.filter(Boolean).map(([d]) => d);
    assert.equal(new Set(names).size, Math.min(10, new Set(cat.links.map((l) => l.domain)).size), cat.key);
    if (names.length) assert.ok(html.split('class="jenga-row')[3].includes(`data-toggle="${esc(slots[6][0])}"`), cat.key);
    for (const d of [...selfDomainsOf(cat), 'blog.naver.com', 'm.blog.naver.com', 'genrank.com']) {
      if (cat.links.some((l) => l.domain === d)) assert.ok(names.includes(d), `${cat.key} ${d}`);
    }
  }
});

test('큰 숫자는 처음·역전·유지·판정 불가를 구분한다', () => {
  const cat = snapshot.categories.find((c) => c.key === 'services-realestate-property-management');
  const start = leaderHtml(cat);
  assert.match(start, /1위 하우스맨<\/span> <b class="lead-num">51<\/b>/);
  assert.match(start, /4주 답변 · GenRank 공식 1위/);
  const flipped = leaderHtml(cat, new Set(['houseman.co.kr']));
  assert.match(flipped, /leader changed/);
  assert.match(flipped, /1위 CBRE Korea<\/span> <b class="lead-num">33<\/b> <span class="lead-note">공식 3위 · 바뀜/);
  assert.match(flipped, /<s>하우스맨 51<\/s> <b>→ 18<\/b>/);
  assert.match(towerHtml(cat, new Set(['houseman.co.kr'])), /top-half tilted/);
  assert.doesNotMatch(towerHtml(cat), /tilted/);
  const solo = { key: 'x', name: 'x', entities: [{ id: '1', slug: 'a', name: 'A', answers: 9 }, { id: '2', slug: 'b', name: 'B', answers: 2 }], links: [{ domain: 'a.kr', entityId: '1', answers: 3 }], domains: [] };
  const kept = leaderHtml(solo, new Set(['a.kr']));
  assert.match(kept, /<b class="lead-num">9 → 6<\/b> <span class="lead-note">1위 유지/);
  assert.doesNotMatch(kept, /changed/);
  solo.links = [{ domain: 'a.kr', entityId: '1', answers: 9 }, { domain: 'a.kr', entityId: '2', answers: 2 }];
  assert.match(leaderHtml(solo, new Set(['a.kr'])), /판정 불가.*남은 답변 0건/);
});

test('외부 문자열은 이스케이프하고 http(s) 만 링크한다', () => {
  assert.equal(esc('<a b="c">\'&'), '&lt;a b=&quot;c&quot;&gt;&#39;&amp;');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:text/html,x'), null);
  assert.equal(safeUrl('https://a.kr/x'), 'https://a.kr/x');
  const cat = { name: '<x>', entities: [{ id: '1', slug: 'a', name: '<img>', answers: 3 }], links: [{ domain: '"><s>', entityId: '1', answers: 2 }], domains: [] };
  assert.doesNotMatch(towerHtml(cat) + leaderHtml(cat), /<img>|<s>|<x>/);
  assert.deepEqual([...parseDrop(cat, 'nope.com')], []);
});

const FLIP_WORDS = /1위가 바뀌었습니다|1위가 [^<]*바뀝니다|뒤집힙니다|1위 바뀜/;
const snapshot = JSON.parse(readFileSync(`${root}data/snapshot.json`, 'utf8'));

test('공동 1위 분야에는 단독 1위가 바뀐다는 문구가 없다', () => {
  const cat = snapshot.categories.find((c) => c.key === 'services-professional-it');
  assert.equal(cat.entities[0].answers, cat.entities[1].answers);
  assert.doesNotMatch(read(`c/${cat.key}/index.html`), FLIP_WORDS);
  let split = 0;
  for (const domain of new Set(cat.links.map((l) => l.domain))) {
    const sim = simulateJenga(cat.entities, cat.links, [domain]);
    assert.equal(sim.wasTiedFirst, true);
    assert.equal(sim.flipped, false);
    const html = verdictHtml(cat, new Set([domain]));
    assert.doesNotMatch(html, FLIP_WORDS, domain);
    if (!sim.tiedFirst) {
      split += 1;
      assert.match(html, /공동 1위에서 .+ 단독 선두로 갈라집니다/);
    }
  }
  assert.ok(split > 0);
  // 출처 페이지의 해당 분야 구역
  for (const page of pages.filter((p) => p.startsWith('s/'))) {
    for (const section of read(page).split('<section>').slice(1)) {
      if (section.startsWith(`<h2><a href="/c/${cat.key}"`)) assert.doesNotMatch(section, FLIP_WORDS, page);
    }
  }
});

test('자사 홈페이지 빼기는 1위의 홈페이지만 빼고, 바깥 근거에 자사·genrank.com 이 없다', () => {
  const cat = snapshot.categories.find((c) => c.key === 'services-realestate-property-management');
  assert.deepEqual(selfDomainsOf(cat), ['houseman.co.kr']);
  assert.equal(simulateJenga(cat.entities, cat.links, selfDomainsOf(cat)).newFirst.name, 'CBRE Korea');
  for (const c of snapshot.categories) {
    const { winner, items } = evidenceFor(c, new Set(selfDomainsOf(c)));
    const self = (winner.selfDomains ?? []).map((s) => s.domain);
    for (const { domain } of items) assert.ok(!self.includes(domain) && !/(^|\.)genrank\.com$/.test(domain), `${c.key} ${domain}`);
  }
});

test('신용카드 탭에서 banksalad.com 을 빼도 shinhancard.com 은 바깥 근거가 아니다', () => {
  const cat = snapshot.categories.find((c) => c.name === '신용카드');
  const { winner, items } = evidenceFor(cat, new Set(['banksalad.com']));
  assert.equal(winner.name, '신한카드 Deep Oil');
  assert.ok(winner.selfDomains.some((s) => s.domain === 'shinhancard.com'));
  assert.ok(items.length > 0);
  assert.ok(!items.some((i) => i.domain === 'shinhancard.com'));
});

test('인용이 있는 모델은 "인용 없음"으로 나오지 않는다', () => {
  let checked = 0;
  for (const cat of snapshot.categories) {
    const table = read(`c/${cat.key}/index.html`).split('<section class="models">')[1];
    const rows = [...table.matchAll(/<tr><th scope="row">[^<]*<\/th><td>(.*?)<\/td><\/tr>/g)];
    assert.equal(rows.length, cat.models.length, cat.key);
    const none = rows.filter(([, cell]) => cell === '인용 없음').length;
    for (const m of cat.models) assert.equal(typeof m.citedAnswers, 'number', `${cat.key} ${m.modelId}`);
    assert.equal(none, cat.models.filter((m) => !m.citedAnswers && !m.topDomain).length, cat.key);
    checked += cat.models.filter((m) => m.citedAnswers > 0).length;
  }
  assert.ok(checked > 0);
});

test('공동 1위 분야는 탑·순위표·색인에서 "공동 1위"로 쓴다', () => {
  const html = read('c/services-professional-it/index.html');
  assert.equal(html.match(/class="lead-name">공동 1위 [^<]+ · [^<]+</g)?.length, 1);
  assert.doesNotMatch(html, /class="lead-name">1위 /);
  assert.equal(html.match(/<span class="pos"><small>공동<\/small>1<\/span>/g)?.length, 2);
  const index = JSON.parse(read('data/index.json'));
  assert.equal(index.categories.find((c) => c.key === 'services-professional-it').tied, true);
});

test('뺀 뒤 새로 생긴 공동 1위는 탑·순위표·판정·설명에서 "공동 1위"로 쓴다', () => {
  const cat = snapshot.categories.find((c) => c.name === '신용카드');
  const dropped = new Set(['banksalad.com']);
  const sim = simulateJenga(cat.entities, cat.links, dropped);
  assert.equal(sim.wasTiedFirst, false);
  assert.equal(sim.tiedFirst, true);
  assert.match(leaderHtml(cat, dropped), /class="lead-name">공동 1위 [^<]+ · [^<]+</);
  assert.equal(rankingHtml(cat, dropped).match(/<small>공동<\/small>1/g)?.length, 2);
  assert.match(verdictHtml(cat, dropped), /공동 1위가 되었습니다/);
  assert.match(verdictHtml(cat, dropped), /href="#after"/);
  assert.equal(evidenceFor(cat, dropped).leaders.length, 2);
  assert.match(read(`c/${cat.key}/index.html`).match(/name="description" content="([^"]+)/)[1], /공동 1위/);
});

test('네이버 블로그 프리셋은 두 블로그 도메인을 함께 뺀다', () => {
  const cat = {
    name: 'x',
    entities: [{ id: '1', slug: 'a', name: 'A', answers: 3, rank: 1 }],
    links: [{ domain: 'blog.naver.com', entityId: '1', answers: 2 }, { domain: 'm.blog.naver.com', entityId: '1', answers: 1 }],
    domains: [],
  };
  const html = presetsHtml(cat, new Set());
  assert.match(html, /data-preset="blog\.naver\.com,m\.blog\.naver\.com" aria-pressed="false" title="[^"]*m\.blog\.naver\.com[^"]*">블로그 2</);
  // 이 분야에 없는 묶음은 칩을 만들지 않는다. 다 뺀 칩은 눌린 상태다.
  assert.equal(html.match(/class="chip"/g).length, 1);
  assert.match(presetsHtml(cat, new Set(['blog.naver.com', 'm.blog.naver.com'])), /aria-pressed="true"/);
  // 둘 다 빼면 전원 0건: 순위 대신 판정 불가 안내와 다시 쌓기 버튼.
  const both = new Set(['blog.naver.com', 'm.blog.naver.com']);
  for (const fragment of [verdictHtml(cat, both), afterHtml(cat, both)]) {
    assert.match(fragment, /남은 답변이 0건이라 순위를 판정할 수 없습니다/);
    assert.match(fragment, /data-reset>블록 다시 쌓기/);
    assert.doesNotMatch(fragment, /1위 유지|독립 출처/);
  }
});

test('404 로 확인된 주소는 배지를 달고 링크하지 않는다', () => {
  const cat = snapshot.categories.find((c) => c.key === 'services-legal-immigration');
  const html = read(`c/${cat.key}/index.html`);
  assert.match(html, /<span class="badge dead">없음 404<\/span>/);
  assert.doesNotMatch(html, /href="https:\/\/www\.iminlawyer\.com\/"/);
  // /how 점검표도 같은 기준이다.
  const how = read('how/index.html');
  const dead = snapshot.urlCheck.results.filter((r) => r.result === 'dead_link');
  assert.ok(dead.length > 0);
  assert.match(how, /없는 페이지 \(404\)/);
  for (const { url } of dead) assert.ok(!how.includes(`<a class="" href="${esc(safeUrl(url))}"`), url);
});

test('분야 제목에 쉼표 뒤 공백이 있고, 블록 도메인은 점 뒤에서 줄을 바꿀 수 있다', () => {
  for (const page of pages.filter((p) => p.startsWith('c/'))) assert.doesNotMatch(read(page), /,출처/, page);
  assert.match(read('index.html'), /<span class="domain">houseman\.<wbr>co\.<wbr>kr<\/span>/);
  assert.equal(linkText('', 'https://a.kr/%EC%A0%84'), 'https://a.kr/전');
  assert.equal(linkText('', 'https://a.kr/%C0'), 'https://a.kr/%C0');
});

test('모든 og:image PNG 가 dist/og 에 있다', async () => {
  assert.ok(existsSync(`${dist}og`), 'dist/og 가 없습니다. npm run og 를 먼저 실행하세요.');
  const missing = [];
  for (const page of pages) {
    const path = new URL(read(page).match(/property="og:image" content="([^"]+)/)[1].replaceAll('&#39;', "'").replaceAll('&amp;', '&')).pathname;
    // 서버의 경로 대체 규칙을 거치지 않고 PNG 파일 자체를 확인한다.
    if (!existsSync(dist + decodeURIComponent(path).slice(1))) missing.push(path);
  }
  assert.deepEqual(missing, []);
});

test('스냅샷에 휴대폰 번호 경로 URL 이 없다', () => {
  const urls = [...snapshot.categories.flatMap((c) => c.domains.flatMap((d) => d.urls)), ...snapshot.urlCheck.results];
  assert.ok(urls.length > 0);
  assert.deepEqual(urls.filter((u) => new URL(u.url).pathname.split('/').some((s) => /^01[016789]\d{7,8}$/.test(s))), []);
});

test('제출문은 글자 수 제한 안이고 실측 수치·증빙 파일이 맞는다', (t) => {
  const text = readFileSync(`${root}docs/SUBMISSION.md`, 'utf8').replaceAll('\r\n', '\n');
  const section = (name) => text.split(`## ${name}\n`)[1].split('\n## ')[0].trim();
  for (const [name, max] of [['작품 설명', 1980], ['쓴 도구', 480]]) {
    const body = section(name);
    const lf = [...body].length;
    const crlf = lf + body.split('\n').length - 1;
    t.diagnostic(`${name}: LF ${lf}자, CRLF ${crlf}자 (한도 ${max})`);
    assert.ok(crlf <= max, `${name} ${crlf}`);
  }
  const blog = (group) => {
    const sum = (field) => snapshot.categories.reduce((s, c) => s + c.metrics.naverBlog[group][field], 0);
    return `${((sum('responses') / sum('answers')) * 100).toFixed(1)}%(${sum('responses')}/${sum('answers')})`;
  };
  const { ok = 0, redirect = 0, bot_blocked: blocked = 0, dead_link: dead = 0 } = snapshot.urlCheck.summary;
  const body = section('작품 설명');
  for (const fact of [blog('search'), blog('api'), `외부 URL ${snapshot.urlCheck.checked}건: 정상·리디렉션 ${ok + redirect}, 차단 ${blocked}, 404 ${dead}`]) {
    assert.ok(body.includes(fact), fact);
  }
  for (const [kind, label] of [['c', '/c/'], ['e', '/e/'], ['s', '/s/']]) {
    assert.ok(body.includes(`${label} ${pages.filter((p) => p.startsWith(`${kind}/`)).length}`), label);
  }
  const html = pages.filter((p) => p !== '404.html').length;
  assert.ok(body.includes(`총 ${html}개 정적 HTML`), `정적 HTML ${html}`);
  assert.ok(body.includes(`OG PNG ${readdirSync(`${dist}og`, { recursive: true }).filter((f) => f.endsWith('.png')).length}장`));
  for (const f of ['phone-check.md', 'phone-layout.md', 'phone2.png', 'demo.mp4']) assert.ok(existsSync(`${root}docs/${f}`), f);
});

test('뺀 뒤에 .ics 알림 버튼이 있고 일정은 다음 측정 주 일요일 9시(KST)다', () => {
  const cat = snapshot.categories.find((c) => c.key === 'services-realestate-property-management');
  const dropped = new Set(['houseman.co.kr']);
  assert.match(afterHtml(cat, dropped), /data-ics>다음 주 알림 \(\.ics\)<\/button>/);
  const url = `https://source-jenga.vercel.app/c/${cat.key}?drop=houseman.co.kr`;
  const make = (now) => alarmIcs({ week: '2026-12-20', key: cat.key, name: '가, 나; 다', url, dropped, now: Date.parse(now) });
  const ics = make('2026-12-24T00:00:00Z');
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /\r\nDTSTART:20261227T000000Z\r\n/);
  const flat = ics.replaceAll('\r\n ', '');
  assert.ok(flat.includes('SUMMARY:가\\, 나\\; 다 1위 다시 확인'));
  assert.ok(flat.includes('뺀 출처: houseman.co.kr'));
  assert.ok(flat.includes(`\r\nURL:${url}\r\n`));
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  // 이미 지난 일요일이면 다가오는 주로 넘긴다.
  assert.match(make('2027-01-05T00:00:00Z'), /DTSTART:20270110T000000Z/);
});

test('상단 검증함 링크와 안내 문구가 있고 모델 표는 접혀 있다', () => {
  assert.match(read('index.html'), /id="box-link" href="#box-section">내 검증함</);
  assert.match(read('how/index.html'), /id="box-link" href="\/#box-section">/);
  for (const page of ['index.html', 'c/services-financial-creditcards/index.html']) {
    const html = read(page);
    assert.match(html, /담아 두면 다음 측정 주\(매주 일요일\)에 1위가 유지됐는지 바뀌었는지 바로 비교합니다/);
    assert.match(html, /<section class="models"><details><summary>AI 모델별 출처 차이 보기 \(검색형 3종 vs API 3종\)<\/summary>.*<table>.*<\/table><\/details>/s, page);
  }
});

test('HTTP 실측 배지는 받은 응답 코드를 쓰고 실측하지 않은 주소에는 없다', () => {
  assert.match(checkBadge({ check: 'ok', status: 200 }), />열림 200</);
  assert.match(checkBadge({ check: 'redirect', status: 302 }), />이동 302</);
  assert.match(checkBadge({ check: 'bot_blocked', status: 429 }), />차단 429</);
  assert.match(checkBadge({ check: 'dead_link', status: 404 }), />없음 404</);
  assert.equal(checkBadge({ check: null }), '');
  assert.equal(checkBadge({ check: 'timeout_or_error' }), '');
  assert.match(read('index.html'), /<span class="badge">열림 200<\/span>/);
});

test('갱신 실패 사유와 14일 경과를 경고한다', () => {
  const now = Date.parse('2026-12-24T00:00:00Z');
  assert.deepEqual(statusNotice('2026-12-20', { status: 'ok', latestWeek: '2026-12-20' }, now), []);
  assert.match(statusNotice('2026-12-20', { status: 'error', reason: '연속 3회 요청 실패' }, now)[0], /실패했습니다\. \(사유: 수집 중 일시적 오류\)/);
  assert.match(statusNotice('2026-12-20', { status: 'error', reason: 'GENRANK_API_KEY 없음' }, now)[0], /API 인증 설정 확인 필요/);
  assert.match(statusNotice('2026-12-06', { status: 'ok' }, now).join(' '), /2주가 넘었습니다/);
});

test('README 배치표는 실측표와 같고, 예시 주소는 빌드한 페이지로 이어진다', async () => {
  const doc = (name) => readFileSync(root + name, 'utf8');
  const rows = (text) => text.split('\n').filter((l) => /^\| \d+ \|/.test(l)).map((l) => l.split('|').map((c) => c.trim()).filter((c) => c && !c.startsWith('`')));
  assert.equal(rows(doc('README.md')).length, 10);
  assert.deepEqual(rows(doc('README.md')), rows(doc('docs/phone-layout.md')));
  for (const name of ['README.md', 'docs/SUBMISSION.md']) {
    const paths = [...doc(name).matchAll(/https:\/\/source-jenga\.vercel\.app(\/(?:c|e|s|how)[^\s|)]*)/g)].map((m) => m[1]);
    assert.equal(paths.length, 4, name);
    for (const path of paths) assert.ok(await resolveFile(path, dist), `${name} ${path}`);
  }
});

test('서버는 dist 밖을 읽지 않는다', async () => {
  assert.equal(await resolveFile('/..%2Fpackage.json', dist), null);
  assert.equal(await resolveFile('/%E0%A4%A', dist), null);
});
