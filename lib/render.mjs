// 모든 페이지 HTML 과 젠가 탑. Node 전용 API 를 쓰지 않는다 (빌드·브라우저 공용).
// 외부에서 온 문자열은 모두 esc() 를 거치고, 링크는 safeUrl() 을 통과한 http(s) 만 건다.
import { findSingleDropFlips, GENRANK_DOMAIN, NAVER_BLOG_HOSTS, simulateJenga } from './jenga.mjs';

export const SITE_NAME = '하나만 빼 보세요';
export const INTRO = 'AI가 뽑은 1위, 출처 하나 빼도 버틸까?';
export const METHOD_NOTE =
  '같은 답변이 여러 출처를 함께 인용한 경우도 제외되므로 감소 폭은 상한치입니다. 순위는 최근 4주 답변 수 기준입니다.';
const GR = 'https://www.genrank.com/ko-kr';
const ROWS = [2, 3, 2, 3];
/** 핵심 블록 자리: 위에서 3번째 층(2칸)의 오른쪽. */
const PRIME_SLOT = 6;
const FONT_CSS = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';
const FAVICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><g fill="#111111"><path d="M4 4h24v6H4zM4 22h24v6H4z"/></g><path d="M12 13h20v6H12z" fill="#D9381E"/></svg>')}`;

// ---------- 기본 도구 ----------

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);

export function safeUrl(value) {
  const text = String(value ?? '').trim();
  if (!/^https?:\/\//i.test(text)) return null;
  try {
    return new URL(text).href;
  } catch {
    return null;
  }
}

/** 파일 이름과 링크가 함께 쓰는 경로 조각. 경로·URL 에서 뜻이 있는 문자는 '-' 로 바꾼다. */
export function pathSegment(value) {
  const s = String(value ?? '').normalize('NFC').replace(/[/\\?#%\u0000-\u001f\u007f]/g, '-').trim();
  return !s || s === '.' || s === '..' ? '-' : s;
}
export const href = (kind, segment) => `/${kind}/${encodeURIComponent(segment)}`;

export const genrank = {
  category: (key) => `${GR}/c/${encodeURIComponent(key)}`,
  brand: (slug) => `${GR}/e/${encodeURIComponent(slug)}`,
  sources: `${GR}/sources`,
};

const out = (url, label, cls = 'gr') =>
  `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
export const stamp = (week) =>
  `<p class="stamp">${esc(week)} 주 측정 · 출처: ${out('https://www.genrank.com', 'GenRank.com', '')}</p>`;
const pct = (v) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '자료 없음');

/** 제목이 없거나 주소 그대로면 퍼센트 인코딩 한글을 풀어 보여 준다. href 에는 쓰지 않는다. */
export function linkText(title, url) {
  const text = String(title || url);
  if (!/^https?:\/\//i.test(text)) return text;
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

// ---------- 카테고리 계산 ----------

export function linkTotals(cat) {
  const m = new Map();
  for (const l of cat.links) m.set(l.domain, (m.get(l.domain) ?? 0) + l.answers);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** "자사 홈페이지 빼기"와 첫 화면 통계가 같은 기준을 쓴다: 처음 1위 브랜드의 홈페이지만. */
export function selfDomainsOf(cat) {
  const first = simulateJenga(cat.entities, cat.links).originalFirst;
  return (first?.selfDomains ?? []).map((s) => s.domain);
}

const isGenrankDomain = (d) => d === GENRANK_DOMAIN || d.endsWith(`.${GENRANK_DOMAIN}`);
const tiedAtStart = (cat) => simulateJenga(cat.entities, cat.links).wasTiedFirst;
const firstLabel = (cat) => (tiedAtStart(cat) ? '공동 1위' : '1위');

/** 처음부터 공동 1위인 분야에서 블록을 뺀 결과를 말하는 문장. */
const tieOutcome = (sim) =>
  sim.tiedFirst ? `${sim.newFirst.name} 포함 공동 1위입니다` : `공동 1위에서 ${sim.newFirst.name} 단독 선두로 갈라집니다`;

const ZERO_MESSAGE = '남은 답변이 0건이라 순위를 판정할 수 없습니다';
const leadersOf = (sim) => (sim.tiedFirst ? sim.ranking.filter((e) => e.remaining === sim.ranking[0].remaining) : [sim.newFirst]);
const leaderNames = (sim) => leadersOf(sim).map((e) => e.name).join(' · ');

/** GenRank 공식 순위. 자료가 없으면 빈 문자열. */
const officialText = (e) => (Number.isFinite(e.rank) ? `GenRank 공식 ${e.rank}위` : '');

/** 4주 답변 순위(출처를 빼기 전)와 GenRank 공식 순위를 나란히 쓴다. 다르면 눈에 띄게. */
function rankNote(sim, e) {
  const tied = sim.wasTiedFirst && e.answers === sim.originalFirst.answers;
  const differs = Number.isFinite(e.rank) && e.rank !== (tied ? 1 : e.position);
  const official = officialText(e);
  return `<small class="official${differs ? ' diff' : ''}">4주 답변 ${tied ? '공동 1' : e.position}위${official ? ` · ${official}` : ''}</small>`;
}

const URL_LABEL = '해당 도메인에서 이 분야에 인용된 대표 페이지 (특정 브랜드 전용 글이 아닐 수 있음)';

const CHECK_BADGE = { ok: '열림', redirect: '이동', bot_blocked: '차단', dead_link: '없음' };

/** 외부 HTTP 실측 배지. 실측하지 않았거나 응답을 못 받은 주소에는 붙이지 않고, 코드는 받은 값만 쓴다. */
export function checkBadge(u) {
  const label = CHECK_BADGE[u.check];
  if (!label) return '';
  const code = Number.isInteger(u.status) ? ` ${u.status}` : '';
  return `<span class="${u.check === 'dead_link' ? 'badge dead' : 'badge'}">${label}${code}</span>`;
}

/** 404 로 확인된 주소는 링크를 걸지 않고 배지를 붙인다. */
const urlItem = (u) =>
  u.check === 'dead_link'
    ? `<li>${checkBadge(u)} ${esc(linkText(u.title, u.url))}</li>`
    : `<li>${checkBadge(u)} ${out(safeUrl(u.url), linkText(u.title, u.url), 'ev')}</li>`;

const urlList = (urls) => {
  const items = (urls ?? []).filter((u) => safeUrl(u.url)).map(urlItem).join('');
  return items ? `<p class="small">${URL_LABEL}</p><ul class="urls">${items}</ul>` : '';
};

export const primaryDomain = (cat) => cat.flip?.domain ?? findSingleDropFlips(cat.entities, cat.links)[0]?.domain ?? linkTotals(cat)[0]?.[0] ?? null;

/** ?drop= 값을 이 카테고리에 실제로 있는 블록으로만 거른다. */
export function parseDrop(cat, value) {
  const known = new Set(cat.links.map((l) => l.domain));
  return new Set(String(value ?? '').split(',').filter((d) => known.has(d)));
}

/** 브랜드의 독립 출처 도메인(자사 홈페이지·genrank.com·뺀 블록 제외). 대표 URL 은 도메인의 것이지 브랜드의 것이 아니다. */
function independentSources(cat, brand, dropped) {
  const self = new Set((brand.selfDomains ?? []).map((s) => s.domain));
  return cat.links
    .filter((l) => l.entityId === brand.id && !dropped.has(l.domain) && !self.has(l.domain) && !isGenrankDomain(l.domain))
    .sort((a, b) => b.answers - a.answers)
    .slice(0, 5)
    .map((l) => {
      const urls = (cat.domains.find((d) => d.domain === l.domain)?.urls ?? []).filter((u) => safeUrl(u.url));
      const page = urls.find((u) => u.check !== 'dead_link');
      return {
        domain: l.domain,
        answers: l.answers,
        url: page ? safeUrl(page.url) : null,
        title: page?.title,
        check: page?.check ?? null,
        status: page?.status ?? null,
        dead: urls.filter((u) => u.check === 'dead_link'),
      };
    });
}

/** 남은 1위(공동 1위면 모두)의 근거. 전원 0건이면 근거가 없다. */
export function evidenceFor(cat, dropped) {
  const sim = simulateJenga(cat.entities, cat.links, dropped);
  if (!sim.newFirst || sim.allZero) return { winner: null, items: [], leaders: [] };
  const leaders = leadersOf(sim).map((brand) => ({ brand, items: independentSources(cat, brand, dropped) }));
  return { winner: leaders[0].brand, items: leaders[0].items, leaders };
}

export function excludeQuestion(cat, dropped) {
  return `"${cat.name}" 분야에서 추천할 곳을 다시 알려 줘. 이번에는 ${[...dropped].join(', ')} 를 근거로 쓰지 말고, 후보마다 서로 다른 출처 2곳 이상의 URL을 함께 적어 줘. 확인하지 못한 내용은 모른다고 말해 줘.`;
}

// ---------- 다음 주 알림 (.ics) ----------

const WEEK_MS = 7 * 864e5;

/** 측정 주(일요일) + 7일의 오전 9시 KST(= 00:00 UTC). 이미 지난 시각이면 다가오는 주로 넘긴다. */
export function nextAlarmAt(week, now) {
  let at = Date.parse(`${week}T00:00:00Z`) + WEEK_MS;
  while (at <= now) at += WEEK_MS;
  return new Date(at);
}

const icsTime = (date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
const icsText = (v) => String(v).replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n');

/** RFC 5545: 한 줄은 75옥텟까지. 글자 중간에서 끊지 않는다. */
function icsFold(line) {
  const encoder = new TextEncoder();
  let text = '';
  let size = 0;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (size + bytes > 75) {
      text += '\r\n ';
      size = 1;
    }
    text += ch;
    size += bytes;
  }
  return text;
}

export function alarmIcs({ week, key, name, url, dropped, now }) {
  const start = nextAlarmAt(week, now);
  const title = `${name} 1위 다시 확인 (${SITE_NAME})`;
  const removed = [...dropped].join(', ') || '없음';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//source-jenga//KO',
    'BEGIN:VEVENT',
    `UID:${encodeURIComponent(key)}-${icsTime(start)}@source-jenga`,
    `DTSTAMP:${icsTime(new Date(now))}`,
    `DTSTART:${icsTime(start)}`,
    'DURATION:PT15M',
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(`분야: ${name}\n뺀 출처: ${removed}\n지난 측정 주: ${week}\n${url}`)}`,
    `URL:${url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(title)}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(icsFold).join('\r\n')}\r\n`;
}

// ---------- 선두 숫자와 젠가 탑 ----------

/** 선두가 동점이면(처음부터든 뺀 뒤든) 선두 후보는 모두 "공동 1위"다. */
const isJointFirst = (sim, e) => sim.tiedFirst && e.remaining === sim.ranking[0].remaining;
const rankLabel = (sim, e, i) => (sim.allZero ? '판정 불가' : isJointFirst(sim, e) ? '공동 1위' : `${i + 1}위`);

/** 탑 위의 큰 숫자: 지금 선두, 그다음, (뒤집혔으면) 전 1위. */
export function leaderHtml(cat, dropped = new Set()) {
  const sim = simulateJenga(cat.entities, cat.links, dropped);
  const first = sim.originalFirst;
  if (!first) return '';
  if (sim.allZero) return '<div class="leader"><p class="lead"><b class="lead-num text">판정 불가</b> <span class="lead-note">남은 답변 0건</span></p></div>';
  const leaders = leadersOf(sim);
  const top = leaders[0];
  const joint = leaders.length > 1;
  const flipped = dropped.size > 0 && sim.flipped;
  const split = dropped.size > 0 && sim.wasTiedFirst && !joint;
  const officials = leaders.filter((e) => officialText(e));
  const official = joint ? officials.map((e) => `${e.name} 공식 ${e.rank}위`).join(' · ') : officialText(top);
  let note = ['4주 답변', official].filter(Boolean).join(' · ');
  if (flipped) note = [!joint && officials.length ? `공식 ${top.rank}위` : official, '바뀜'].filter(Boolean).join(' · ');
  else if (split) note = [official, '단독 선두'].filter(Boolean).join(' · ');
  else if (dropped.size && !sim.wasTiedFirst && !joint) note = ['1위 유지', official].filter(Boolean).join(' · ');
  const count = !flipped && !joint && top.removed ? `${top.answers} → ${top.remaining}` : `${top.remaining}`;
  const next = sim.ranking[leaders.length];
  const second =
    next && !(flipped && next.id === first.id)
      ? `<p class="second"><span>${leaders.length + 1}위 ${esc(next.name)}</span> <b>${next.remaining}</b></p>`
      : '';
  const formerLabel = flipped && next?.id === first.id ? `전 1위 · 지금 ${leaders.length + 1}위` : '전 1위';
  const former = flipped ? `<p class="former"><span>${formerLabel}</span> <s>${esc(first.name)} ${first.answers}</s> <b>→ ${first.remaining}</b></p>` : '';
  return `<div class="leader${flipped || split ? ' changed' : ''}"><p class="lead"><span class="lead-name">${joint ? '공동 1위' : '1위'} ${esc(leaderNames(sim))}</span> <b class="lead-num">${count}</b> <span class="lead-note">${esc(note)}</span></p>${second}${former}</div>`;
}

/**
 * 블록마다 팩트 태그 하나 (앞선 것이 이긴다): 1위 자사 → 빼면 역전 → GenRank 재인용 → 네이버 블로그.
 * 뺀 상태와 무관하게 "처음 상태" 기준이다.
 */
function blockTagger(cat) {
  const self = new Set(selfDomainsOf(cat));
  const flips = new Set(findSingleDropFlips(cat.entities, cat.links).map((f) => f.domain));
  return (domain) => {
    if (self.has(domain)) return 'self';
    if (flips.has(domain)) return 'flip';
    if (isGenrankDomain(domain)) return 'selfcite';
    return NAVER_BLOG_HOSTS.includes(domain) ? 'blog' : '';
  };
}

/**
 * 탑의 10칸(위에서부터 2-3-2-3)에 놓을 [도메인, 합산] 목록. 빈칸은 null.
 * 핵심 블록 → 칩 대상 → 합산 상위 순으로 고르고, 긴 이름은 2칸 층에, 나머지는 큰 것부터 아래층에 둔다.
 */
export function towerSlots(cat) {
  const byName = new Map(linkTotals(cat));
  const prime = primaryDomain(cat);
  const size = ROWS.reduce((a, b) => a + b);
  const picked = [...new Set([prime, ...selfDomainsOf(cat), ...NAVER_BLOG_HOSTS, GENRANK_DOMAIN, ...byName.keys()])]
    .filter((d) => byName.has(d))
    .slice(0, size);
  const rest = picked.filter((d) => d !== prime).sort((a, b) => byName.get(b) - byName.get(a) || a.localeCompare(b));
  const wide = [...rest].sort((a, b) => b.length - a.length).slice(0, 3);
  const narrow = rest.filter((d) => !wide.includes(d));
  const slots = Array(size).fill(null);
  const put = (at, domain) => {
    if (domain) slots[at] = [domain, byName.get(domain)];
  };
  put(PRIME_SLOT, prime);
  for (const at of [5, 0, 1]) put(at, wide.shift());
  for (const at of [7, 8, 9, 2, 3, 4]) put(at, narrow.shift());
  return slots;
}

export function towerHtml(cat, dropped = new Set()) {
  const sim = simulateJenga(cat.entities, cat.links, dropped);
  const tagOf = blockTagger(cat);
  const prime = primaryDomain(cat);
  const flips = findSingleDropFlips(cat.entities, cat.links).some((f) => f.domain === prime);
  // 처음부터 공동 1위면 "1위 자사"라고 단정하지 않는다.
  const words = { self: sim.wasTiedFirst ? '자사' : '1위 자사', flip: '빼면 역전', selfcite: '재인용', blog: '블로그' };
  const block = (slot) => {
    if (!slot) return '<span class="jenga-empty" aria-hidden="true"></span>';
    const [domain, answers] = slot;
    const gone = dropped.has(domain);
    const kind = tagOf(domain);
    const isPrime = domain === prime;
    const tag = isPrime && (kind === 'self' || kind === 'flip') ? words[kind] : '';
    const cls = ['jenga-block', kind && `block-${kind}`, isPrime && (flips ? 'prime prime-flip' : 'prime'), gone && 'gone'].filter(Boolean).join(' ');
    const label = `${domain} 블록, ${gone ? '뺀 상태, 누르면 다시 끼웁니다' : [`브랜드 합산 ${answers}`, words[kind]].filter(Boolean).join(', ')}`;
    return `<button type="button" class="${cls}" data-toggle="${esc(domain)}" aria-pressed="${gone}" aria-label="${esc(label)}" title="${esc(`${domain} · 합산 ${answers}`)}"><span class="domain">${esc(domain).replaceAll('.', '.<wbr>')}</span>${tag ? `<span class="tag">${tag}</span>` : ''}<span class="off">뺐음</span></button>`;
  };
  const slots = towerSlots(cat);
  let at = 0;
  const rows = ROWS.map((size, i) => {
    const cells = slots.slice(at, (at += size)).map(block).join('');
    const top = i < 2 ? ` top-half${dropped.size && sim.flipped ? ' tilted' : ''}` : '';
    return `<div class="jenga-row cols-${size}${top}">${cells}</div>`;
  }).join('');
  const label = `${cat.name} 젠가 탑. ${sim.ranking.slice(0, 2).map((e, i) => `${rankLabel(sim, e, i)} ${e.name} 답변 ${e.remaining}`).join(', ')}`;
  return `<div class="tower" data-key="${esc(cat.key)}" role="group" aria-label="${esc(label)}">${rows}</div>`;
}

// ---------- 조각 (빌드와 브라우저가 같은 결과를 그린다) ----------

export function verdictHtml(cat, dropped) {
  const sim = simulateJenga(cat.entities, cat.links, dropped);
  const a = sim.originalFirst;
  if (!a) return '<p>비교할 후보가 없습니다.</p>';
  if (!dropped.size) {
    if (sim.wasTiedFirst) {
      const names = sim.ranking.filter((e) => e.answers === a.answers).map((e) => e.name).join(' · ');
      return `<p>지금은 <b>${esc(names)}</b> 4주 답변 공동 1위입니다(답변 ${a.answers}).</p>`;
    }
    if (cat.flip) {
      const { domain, from, to } = cat.flip;
      const after = simulateJenga(cat.entities, cat.links, [domain]);
      const result = after.tiedFirst
        ? `${esc(leaderNames(after))}가 ${to.after}로 공동 1위, ${esc(from.name)} ${from.after}`
        : `${esc(to.name)} ${to.after}, ${esc(from.name)} ${from.after}`;
      return `<p><b>${esc(domain)}</b> 하나를 빼면 ${result}로 <b class="red">뒤집힙니다</b>.</p>`;
    }
    return `<p>블록 하나만으로는 단독 1위가 뒤집히지 않습니다.</p>`;
  }
  if (sim.allZero) {
    return `<p class="red"><b>${ZERO_MESSAGE}.</b></p><button type="button" data-reset>블록 다시 쌓기</button>`;
  }
  const jump = '<a class="jump" href="#after">근거·다시 묻기·공유 보기 ↓</a>';
  const b = sim.newFirst;
  let line;
  if (sim.wasTiedFirst) {
    line = `<p class="${sim.tiedFirst ? 'green' : 'red'}"><b>${esc(tieOutcome(sim))}.</b> 남은 답변 ${b.remaining} (전 ${b.answers})</p>`;
  } else if (sim.flipped) {
    line = sim.tiedFirst
      ? `<p class="red"><b>1위가 바뀌었습니다. ${esc(leaderNames(sim))} 공동 1위가 되었습니다.</b> 남은 답변 ${b.remaining} · ${esc(a.name)} ${a.answers} → ${a.remaining}</p>`
      : `<p class="red"><b>1위가 바뀌었습니다.</b> ${esc(b.name)} ${b.remaining} · ${esc(a.name)} ${a.answers} → ${a.remaining}</p>`;
  } else {
    line = sim.tiedFirst
      ? `<p class="green"><b>${esc(leaderNames(sim))} 공동 1위가 되었습니다.</b> 남은 답변 ${a.remaining} (${esc(a.name)} 전 ${a.answers})</p>`
      : `<p class="green"><b>${esc(a.name)}, 1위 유지.</b> 남은 답변 ${a.remaining} (전 ${a.answers})</p>`;
  }
  return `${line}${jump}`;
}

/** 메인 버튼은 왜 그 블록인지까지 말한다. */
function primaryLabel(cat, domain) {
  const d = esc(domain);
  switch (blockTagger(cat)(domain)) {
    case 'self':
      return `${firstLabel(cat)} 자사 ${d} 빼기`;
    case 'flip':
      return `빼면 역전 · ${d} 빼기`;
    case 'selfcite':
      return `재인용 ${d} 빼기`;
    default:
      return `${d} 블록 빼기`;
  }
}

export function presetsHtml(cat, dropped) {
  const known = new Set(cat.links.map((l) => l.domain));
  const self = selfDomainsOf(cat).filter((d) => known.has(d));
  const blogs = NAVER_BLOG_HOSTS.filter((d) => known.has(d));
  const gr = [...known].filter(isGenrankDomain);
  // 이 분야에 없는 묶음은 칩을 만들지 않는다. 켜진 칩을 다시 누르면 그 묶음을 되돌린다.
  const chip = (label, list, what) =>
    list.length
      ? `<button type="button" class="chip" data-preset="${esc(list.join(','))}" aria-pressed="${list.every((d) => dropped.has(d))}" title="${esc(`${what}: ${list.join(', ')}`)}">${label}</button>`
      : '';
  const chips = [
    chip('자사', self, '자사 홈페이지 빼기'),
    chip(blogs.length > 1 ? `블로그 ${blogs.length}` : '블로그', blogs, '네이버 블로그 빼기'),
    chip('재인용', gr, 'GenRank 재인용 빼기'),
  ].join('');
  const prime = primaryDomain(cat);
  const main = !prime
    ? ''
    : dropped.size
      ? '<button type="button" class="primary" data-reset>블록 다시 쌓기</button>'
      : `<button type="button" class="primary" data-toggle="${esc(prime)}">${primaryLabel(cat, prime)}</button>`;
  return `${main}${chips ? `<div class="presets">${chips}</div>` : ''}<div class="history"><button type="button" data-undo>되돌리기</button><span aria-hidden="true">·</span><button type="button" data-reset${dropped.size ? '' : ' disabled'}>초기화</button></div>`;
}

const brandName = (e) => (e.seg ? `<a href="${esc(href('e', e.seg))}">${esc(e.name)}</a>` : esc(e.name));

export function rankingHtml(cat, dropped) {
  const sim = simulateJenga(cat.entities, cat.links, dropped);
  return `<ol class="ranking">${sim.ranking
    .slice(0, 5)
    .map(
      (e) =>
        `<li><span class="pos">${sim.allZero ? '–' : isJointFirst(sim, e) ? '<small>공동</small>1' : e.newPosition}</span><span class="who">${brandName(e)} ${out(genrank.brand(e.slug), 'GenRank')}${rankNote(sim, e)}</span><span class="num">${e.removed ? `${e.answers} → <b>${e.remaining}</b>` : e.answers}</span></li>`,
    )
    .join('')}</ol>`;
}

export function afterHtml(cat, dropped) {
  if (!dropped.size) return '<p class="small">블록을 빼면 여기에서 남은 1위의 근거를 확인하고, 다시 묻고, 공유할 수 있습니다.</p>';
  const { leaders } = evidenceFor(cat, dropped);
  if (!leaders.length) return `<p>${ZERO_MESSAGE}.</p><button type="button" data-reset>블록 다시 쌓기</button>`;
  const source = (brand, i) => {
    const page = i.url
      ? `<small>${URL_LABEL}</small>${checkBadge(i)} ${out(i.url, linkText(i.title, i.url), 'ev')}`
      : '';
    const dead = i.dead.map((u) => `<small>${checkBadge(u)} ${esc(linkText('', u.url))}</small>`).join('');
    return `<li><b>${esc(i.domain)}</b> · 4주 함께 인용된 답변 ${i.answers} ${out(genrank.brand(brand.slug), 'GenRank 원본')}${page}${dead}</li>`;
  };
  const blocks = leaders
    .map(
      ({ brand, items }) =>
        `<h3>${esc(brand.name)}의 독립 출처</h3>${items.length ? `<ul class="plain">${items.map((i) => source(brand, i)).join('')}</ul>` : '<p>남은 블록 중에는 자사 홈페이지와 genrank.com 을 뺀 출처가 없습니다.</p>'}`,
    )
    .join('');
  return `${blocks}<div class="actions"><button type="button" data-copy>방금 뺀 출처를 제외하고 다시 묻기 (복사)</button><button type="button" data-share>이 상태 공유</button><button type="button" data-save>내 검증함 담기</button><button type="button" data-ics>다음 주 알림 (.ics)</button></div><textarea class="fallback" rows="4" readonly hidden aria-label="직접 복사할 내용"></textarea>`;
}

export function sourceTableHtml(cat, dropped) {
  const rows = linkTotals(cat).map(([domain, total]) => {
    const info = cat.domains.find((d) => d.domain === domain);
    const who = cat.links
      .filter((l) => l.domain === domain)
      .sort((a, b) => b.answers - a.answers)
      .map((l) => `${esc(cat.entities.find((e) => e.id === l.entityId)?.name)} ${l.answers}`)
      .join(', ');
    const gone = dropped.has(domain);
    const name = info?.seg ? `<a href="${esc(href('s', info.seg))}">${esc(domain)}</a>` : esc(domain);
    return `<li class="${gone ? 'gone' : ''}"><div class="row"><p><b>${name}</b> ${out(genrank.sources, 'GenRank')}<small>합산(4주) ${total} · ${info?.responses ? `인용 집계(1주) ${info.responses} · ` : ''}브랜드 연결(4주) ${who}</small></p><button type="button" class="js-only" data-toggle="${esc(domain)}" aria-pressed="${gone}">${gone ? '되돌리기' : '빼기'}</button></div>${urlList(info?.urls)}</li>`;
  });
  return rows.length ? `<ul class="sources">${rows.join('')}</ul>` : '<p>출처 연결 자료가 없습니다.</p>';
}

/** 브라우저가 다시 그리는 데 필요한 만큼만 담는다. */
export function dataScript(week, cats) {
  const json = JSON.stringify({ week, cats }).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
  return `<script type="application/json" id="jenga-data">${json}</script>`;
}

// ---------- 페이지 틀 ----------

export const isStale = (week, now) => now - Date.parse(`${week}T00:00:00Z`) >= 14 * 864e5;
export const staleMessage = (week) => `마지막 측정 주(${week})로부터 2주가 넘었습니다. 새 측정 주 갱신이 필요합니다.`;

function safeReason(reason) {
  const s = String(reason ?? '');
  if (!s) return '';
  if (/429|한도|quota|rate/i.test(s)) return 'API 호출 한도 초과';
  if (/401|403|인증|키|GENRANK_API_KEY/i.test(s)) return 'API 인증 설정 확인 필요';
  if (/timeout|시간|연결|network|fetch/i.test(s)) return 'API 응답 지연·연결 오류';
  return '수집 중 일시적 오류';
}

/** 갱신 실패(공개 사유 포함)·미반영 주·14일 경과 경고. 문제가 없으면 빈 배열. */
export function statusNotice(week, status, now) {
  const problems = [];
  if (!status || !['ok', 'up_to_date'].includes(status.status)) {
    const why = safeReason(status?.reason);
    problems.push(`최근 데이터 갱신에 실패했습니다.${why ? ` (사유: ${why})` : ''}`);
  }
  if (status?.latestWeek && status.latestWeek !== week) problems.push(`${status.latestWeek} 주 자료는 아직 반영하지 못했습니다.`);
  if (isStale(week, now)) problems.push(staleMessage(week));
  return problems;
}

export function layout(site, { path, title, description, og, body, data = '' }) {
  const { week, status, origin, now } = site;
  const problems = statusNotice(week, status, now);
  // 검증함이 없는 페이지에서는 첫 화면의 검증함으로 보낸다.
  const boxHref = body.includes('id="box-section"') ? '#box-section' : '/#box-section';
  const url = `${origin}${path}`;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="ko_KR">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(`${origin}${og}`)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${FAVICON}">
<link rel="stylesheet" href="${FONT_CSS}">
<link rel="stylesheet" href="/style.css">
<script type="module" src="/app.js"></script>
</head>
<body data-week="${esc(week)}">
<header class="top"><a href="/" class="brand">${SITE_NAME}</a><nav><a href="/#categories">${site.categories.length}개 분야</a><a href="/how">방법</a><a class="js-only" id="box-link" href="${boxHref}">내 검증함</a></nav></header>
<p class="notice" id="stale"${problems.length ? '' : ' hidden'}>${esc(problems.join(' '))} 아래는 ${esc(week)} 주 측정값입니다.</p>
${body}
<footer>${stamp(week)}<p class="small">${METHOD_NOTE}</p><p class="small">GenRank와 별개로 만든 검증 도구입니다. 순위는 품질 평가가 아니라 AI 답변에 언급된 횟수입니다.</p></footer>
<p id="toast" role="status" aria-live="polite"></p>
${data}
</body>
</html>
`;
}

// ---------- 젠가 화면 (첫 화면·카테고리 공용) ----------

export const playHtml = (cat, dropped = new Set()) =>
  `<div id="leader">${leaderHtml(cat, dropped)}</div><div id="tower">${towerHtml(cat, dropped)}</div><div id="controls" class="js-only">${presetsHtml(cat, dropped)}</div><noscript><p class="small">자바스크립트를 켜면 블록을 직접 뺄 수 있습니다. 결과와 출처표는 아래에서 읽을 수 있습니다.</p></noscript><div id="verdict" aria-live="polite">${verdictHtml(cat, dropped)}</div>`;

function modelsHtml(cat) {
  const row = (m) => {
    // 수집 API 는 상위 도메인만 주므로, 인용은 있는데 그 안에 없을 수 있다.
    let cell = '인용 없음';
    if (m.topDomain) cell = `${esc(m.topDomain)}<small>답변 ${m.answers} 중 ${m.topDomainResponses}</small>`;
    else if (m.citedAnswers > 0) cell = `수집한 상위 출처 밖<small>답변 ${m.answers} 중 ${m.citedAnswers}건에 인용 있음</small>`;
    return `<tr><th scope="row">${esc(m.name ?? m.modelId)}</th><td>${cell}</td></tr>`;
  };
  const group = (label, isSearch) => {
    const list = (cat.models ?? []).filter((m) => (m.collection === 'serp') === isSearch);
    return list.length ? `<tbody><tr><th scope="rowgroup" colspan="2">${label} ${list.length}종</th></tr>${list.map(row).join('')}</tbody>` : '';
  };
  const blog = cat.naverBlog;
  const count = (isSearch) => (cat.models ?? []).filter((m) => (m.collection === 'serp') === isSearch).length;
  return `<details><summary>AI 모델별 출처 차이 보기 (검색형 ${count(true)}종 vs API ${count(false)}종)</summary>${blog ? `<p>네이버 블로그 인용률: 검색형 AI ${pct(blog.search.rate)} · API AI ${pct(blog.api.rate)}</p>` : ''}<table><thead><tr><th scope="col">모델</th><th scope="col">가장 많이 인용한 출처</th></tr></thead>${group('검색형 AI', true)}${group('API AI', false)}</table></details>`;
}

export function detailHtml(site, cat, dropped = new Set()) {
  return `<section><h2>${esc(cat.name)} 순위 ${out(genrank.category(cat.key), 'GenRank에서 보기')}</h2><div id="ranking">${rankingHtml(cat, dropped)}</div>${stamp(site.week)}</section>
<section id="after">${afterHtml(cat, dropped)}</section>
<section><h2>블록이 된 출처</h2><p class="small">아래 "합산(4주)"과 브랜드 옆 숫자는 브랜드 연결(4주)의 인용 답변입니다. 더한 값은 같은 답변이 여러 번 셀 수 있습니다. "인용 집계"는 출처 단위로 따로 받은 ${esc(site.week)} 주 1주치라, 4주치인 합산과 기간이 다릅니다.</p><div id="sources">${sourceTableHtml(cat, dropped)}</div><p class="small">${METHOD_NOTE}</p>${stamp(site.week)}</section>
<section class="models">${modelsHtml(cat)}${stamp(site.week)}</section>`;
}

const boxHtml = '<section class="js-only" id="box-section"><h2>내 검증함</h2><p class="small">담아 두면 다음 측정 주(매주 일요일)에 1위가 유지됐는지 바뀌었는지 바로 비교합니다</p><div id="box"><p class="small">담은 항목이 없습니다.</p></div></section>';

export function renderCategory(site, cat) {
  const first = cat.entities[0];
  const flip = cat.flip;
  const title = `${cat.name} AI 추천 ${firstLabel(cat)} ${first.name}, 출처를 빼면?${cat.titleSuffix ?? ''} | ${SITE_NAME}`;
  const official = officialText(first) && first.rank !== 1 ? `, ${officialText(first)}` : '';
  let change = '';
  if (flip) {
    const after = simulateJenga(cat.entities, cat.links, [flip.domain]);
    change = after.tiedFirst
      ? `${flip.from.name} ${flip.from.before}→${flip.from.after}, ${leaderNames(after)}가 ${flip.to.after}로 공동 1위가 됩니다`
      : `${flip.from.name} ${flip.from.before}→${flip.from.after}, ${flip.to.name} ${flip.to.before}→${flip.to.after}로 1위가 바뀝니다`;
  }
  const description = flip
    ? `${cat.name}: ${flip.domain} 출처 하나를 빼면 ${change}. ${site.week} 주 GenRank 측정.`
    : `${cat.name}: 4주 답변 ${firstLabel(cat)} ${first.name}(답변 ${first.answers}${official})가 기대는 출처를 하나씩 빼 보세요. ${site.week} 주 GenRank 측정.`;
  return layout(site, {
    path: href('c', cat.seg),
    title,
    description,
    og: `/og/c/${encodeURIComponent(cat.seg)}.png`,
    data: dataScript(site.week, { [cat.key]: cat.slim }),
    body: `<main class="split" data-category="${esc(cat.key)}">
<div class="masthead"><h1>${esc(cat.name)}, 출처 하나를 빼면 1위는?</h1><p class="situation">${esc(cat.parentName ?? '')} ${out(genrank.category(cat.key), 'GenRank')}</p></div>
<div id="stage">${playHtml(cat.slim)}</div>
<div class="detail"><div id="detail">${detailHtml(site, cat.slim)}</div>${boxHtml}<section id="others"><h2>다른 분야로 바로 가기</h2>${categoryList(site.categories.filter((c) => c !== cat))}</section></div>
</main>`,
  });
}

const URL_SHORT = { ok: '정상', redirect: '이동', bot_blocked: '차단', dead_link: '404 없음', timeout_or_error: '시간 초과·오류', skipped: '점검 안 함' };
export const urlBreakdown = (summary) =>
  Object.entries(URL_SHORT)
    .filter(([k]) => summary?.[k])
    .map(([k, label]) => `${label} ${summary[k]}`)
    .join(' · ');

function factsHtml(site) {
  const f = site.facts;
  const u = site.urlCheck;
  const opened = (u.summary?.ok ?? 0) + (u.summary?.redirect ?? 0);
  return `<section><h2>${f.categoryCount}개 분야를 실제로 세어 보니</h2><ul class="facts">
<li><b>${f.singleDropFlipCategories}/${f.soleFirstCategories}</b> 단독 1위가 있는 분야 중, 출처 하나만 빼도 1위가 뒤집히는 곳.</li>
<li><b>${f.selfRemovalFlipCategories}/${f.selfDependentFirstCategories}</b> 단독 1위가 자사·운영사 홈페이지에 기대는 분야 중, 그 홈페이지를 빼면 1위가 바뀌는 곳.</li>
<li><b>${f.genrankCitedCategories}/${f.categoryCount}</b> AI 답변이 genrank.com 자체를 다시 인용한 분야.</li>
<li><b>${pct(f.naverBlog.searchRate)} 대 ${pct(f.naverBlog.apiRate)}</b> 검색형 AI와 API AI의 네이버 블로그 인용률. 인용 URL ${u.checked}건 점검, 정상·리디렉션 ${opened}건 (${urlBreakdown(u.summary)}). <a href="/how">점검 결과</a></li>
</ul>${stamp(site.week)}</section>`;
}

const categoryList = (cats) =>
  `<ul class="catlist">${cats
    .map((c) => {
      const e = c.entities[0];
      const official = officialText(e) ? ` · <span${e.rank !== 1 ? ' class="diff"' : ''}>${officialText(e)}</span>` : '';
      return `<li><a href="${esc(href('c', c.seg))}">${esc(c.name)}<small>4주 답변 ${firstLabel(c)} ${esc(e.name)}${official}${c.flip ? ' · 블록 하나로 뒤집힘' : ''}</small></a></li>`;
    })
    .join('')}</ul>`;

export function renderHome(site) {
  const tabs = site.featured;
  const cur = tabs[0].cat;
  const tabLinks = tabs
    .map((t, i) => `<a href="${esc(href('c', t.cat.seg))}" data-tab="${esc(t.cat.key)}" data-situation="${esc(t.situation)}"${i ? '' : ' aria-current="true"'}>${esc(t.label)}</a>`)
    .join('');
  return layout(site, {
    path: '/',
    title: `${SITE_NAME} · AI 추천 1위의 출처 젠가`,
    description: `${INTRO} ${site.categories.length}개 소비 분야의 AI 추천 순위에서 출처를 빼고 1위가 바뀌는지 확인합니다. ${site.week} 주 GenRank 측정.`,
    og: '/og/home.png',
    data: dataScript(site.week, Object.fromEntries(tabs.map((t) => [t.cat.key, t.cat.slim]))),
    body: `<main class="split" data-category="${esc(cur.key)}">
<div class="masthead"><h1>${INTRO}</h1><p class="situation" id="situation">${esc(tabs[0].situation)}</p><nav class="tabs" aria-label="대표 붕괴 사례">${tabLinks}</nav></div>
<div id="stage">${playHtml(cur.slim)}</div>
<div class="detail"><div id="detail">${detailHtml(site, cur.slim)}</div>
${factsHtml(site)}
<section id="categories"><h2>분야와 브랜드 찾기</h2><div class="js-only"><label for="q">분야나 브랜드 이름</label><input id="q" type="search" autocomplete="off"><div id="results" aria-live="polite"></div></div>${categoryList(site.categories)}${stamp(site.week)}</section>
${boxHtml}</div>
</main>`,
  });
}

// ---------- 브랜드·출처·방법 ----------

export function renderEntity(site, brand) {
  const rows = brand.appearances.map(({ cat, entity }) => {
    const sim = simulateJenga(cat.entities, cat.links);
    const me = sim.ranking.find((e) => e.id === entity.id);
    const self = new Set((entity.selfDomains ?? []).map((s) => s.domain));
    const sources = cat.links
      .filter((l) => l.entityId === entity.id)
      .sort((a, b) => b.answers - a.answers)
      .map((l) => {
        const seg = site.sourceSegments.get(l.domain);
        return `<li>${seg ? `<a href="${esc(href('s', seg))}">${esc(l.domain)}</a>` : esc(l.domain)} 답변 ${l.answers}${self.has(l.domain) ? ' · 자사 홈페이지' : ''} ${out(genrank.sources, 'GenRank')}</li>`;
      })
      .join('');
    return `<section><h2><a href="${esc(href('c', cat.seg))}">${esc(cat.name)}</a> ${out(genrank.category(cat.key), 'GenRank')}</h2>${rankNote(sim, me)}<p>4주 답변 ${me.answers}건</p>${sources ? `<ul class="plain">${sources}</ul>` : '<p>연결된 출처 자료가 없습니다.</p>'}${stamp(site.week)}</section>`;
  });
  const lead = brand.appearances[0];
  return layout(site, {
    path: href('e', brand.seg),
    title: `${brand.name} AI 추천 근거 출처${brand.titleSuffix ?? ''} | ${SITE_NAME}`,
    description: `${brand.name}${brand.titleSuffix ?? ''}: ${lead.cat.name} 등 ${brand.appearances.length}개 분야의 AI 답변 수와 함께 인용된 출처. ${site.week} 주 GenRank 측정.`,
    og: `/og/e/${encodeURIComponent(brand.seg)}.png`,
    body: `<main class="page"><h1>${esc(brand.name)}의 AI 추천은 어디에 기대나</h1><p>${out(genrank.brand(brand.slug), 'GenRank에서 이 브랜드 보기')}</p>${rows.join('')}</main>`,
  });
}

export function renderSource(site, source) {
  const rows = source.appearances.map((cat) => {
    const info = cat.domains.find((d) => d.domain === source.domain);
    const who = cat.links
      .filter((l) => l.domain === source.domain)
      .sort((a, b) => b.answers - a.answers)
      .map((l) => {
        const e = cat.slim.entities.find((x) => x.id === l.entityId);
        const base = simulateJenga(cat.entities, cat.links);
        return `<li>${brandName(e)} 답변 ${l.answers} ${out(genrank.brand(e.slug), 'GenRank')}${rankNote(base, base.ranking.find((x) => x.id === e.id))}</li>`;
      })
      .join('');
    const sim = simulateJenga(cat.entities, cat.links, [source.domain]);
    let effect = '<p>이 출처를 빼도 1위는 그대로입니다.</p>';
    if (sim.allZero) {
      effect = `<p>이 출처를 빼면 ${ZERO_MESSAGE}.</p>`;
    } else if (sim.wasTiedFirst) {
      effect = `<p${sim.tiedFirst ? '' : ' class="red"'}>이 출처를 빼면 ${esc(tieOutcome(sim))}.</p>`;
    } else if (sim.flipped) {
      effect = sim.tiedFirst
        ? `<p class="red">이 출처를 빼면 1위가 ${esc(sim.originalFirst.name)}에서 바뀌어 ${esc(leaderNames(sim))} 공동 1위가 됩니다.</p>`
        : `<p class="red">이 출처를 빼면 1위가 ${esc(sim.originalFirst.name)}에서 ${esc(sim.newFirst.name)}(으)로 바뀝니다.</p>`;
    } else if (sim.tiedFirst) {
      effect = `<p>이 출처를 빼면 ${esc(leaderNames(sim))} 공동 1위가 됩니다.</p>`;
    }
    return `<section><h2><a href="${esc(href('c', cat.seg))}">${esc(cat.name)}</a> ${out(genrank.category(cat.key), 'GenRank')}</h2>${effect}<p>${info?.responses ? `인용 답변 ${info.responses}건` : '인용 답변 수 자료 없음'}</p><ul class="plain">${who}</ul>${urlList(info?.urls)}${stamp(site.week)}</section>`;
  });
  return layout(site, {
    path: href('s', source.seg),
    title: `${source.domain} 출처를 빼면 바뀌는 AI 추천 | ${SITE_NAME}`,
    description: `${source.domain} 이(가) ${source.appearances.length}개 분야의 AI 추천에 쓰인 방식과, 빼면 1위가 바뀌는지 확인합니다. ${site.week} 주 GenRank 측정.`,
    og: `/og/s/${encodeURIComponent(source.seg)}.png`,
    body: `<main class="page"><h1>${esc(source.domain)}에 기대는 추천</h1><p>${out(genrank.sources, 'GenRank 출처 현황')}</p>${rows.join('')}</main>`,
  });
}

const CHECK_LABEL = { ok: '열림', redirect: '다른 주소로 이동', dead_link: '없는 페이지', bot_blocked: '자동 접속 차단', timeout_or_error: '시간 초과·오류', skipped: '점검 안 함' };

export function renderHow(site) {
  const u = site.urlCheck;
  const summary = Object.entries(u.summary ?? {}).map(([k, n]) => `${CHECK_LABEL[k] ?? k} ${n}`).join(' · ');
  const rows = (u.results ?? [])
    .map((r) => {
      const link = r.result === 'dead_link' ? null : safeUrl(r.url);
      return `<tr><td>${link ? out(link, linkText('', r.url), '') : esc(linkText('', r.url))}</td><td>${esc(CHECK_LABEL[r.result] ?? r.result)}${r.status ? ` (${esc(r.status)})` : ''}</td></tr>`;
    })
    .join('');
  return layout(site, {
    path: '/how',
    title: `계산 방법과 한계 | ${SITE_NAME}`,
    description: `출처를 빼는 계산의 전제(상한치), 자사 홈페이지 판정 규칙, 인용 URL ${u.checked}건 점검 결과, 사용한 GenRank API 경로.`,
    og: '/og/how.png',
    body: `<main class="page"><h1>어떻게 계산했나</h1>
<section><h2>출처 빼기와 상한치</h2><p>남은 답변 = 브랜드 답변 수 − 뺀 도메인이 함께 인용된 답변 수(0 아래로는 내려가지 않음).</p><p>${METHOD_NOTE}</p><p>도메인끼리 같은 답변을 공유하면 두 번 빠질 수 있어 남은 답변은 하한치입니다. 뺀 뒤 기존 1위와 동점이면 역전으로 세지 않고, 화면에는 "공동 1위"로 씁니다. 남은 답변이 모두 0건이면 순위를 판정하지 않습니다. 처음부터 공동 1위인 분야는 1위 역전으로 세지 않습니다. 출처를 뺀 뒤 AI가 실제로 어떻게 답할지를 예측한 것이 아닙니다. 순위는 GenRank 점수가 아닙니다.</p></section>
<section><h2>자사·운영사 홈페이지 판정</h2><ul><li>검증해 둔 도메인–브랜드 대응표에 있거나, 영문 이름·slug 앞부분이 등록 도메인 본체(4자 이상, 일반 단어 제외)와 정확히 같을 때만 인정합니다.</li><li>포털, 블로그, 쇼핑몰, 앱 장터, 위키, 커뮤니티 도메인은 자사 홈페이지로 보지 않습니다.</li><li>놓치는 쪽을 택해 오탐을 줄였습니다. "자사 홈페이지 빼기"는 첫 화면 통계와 같이 그 분야 1위 브랜드의 홈페이지만 뺍니다.</li></ul></section>
<section><h2>인용 URL ${u.checked}건 외부 점검</h2><p>${esc(summary)}</p><p class="small">응답 코드만 확인했습니다. 본문 내용의 정확성은 확인하지 않았습니다.</p><table><thead><tr><th scope="col">URL</th><th scope="col">결과</th></tr></thead><tbody>${rows}</tbody></table>${stamp(site.week)}</section>
<section><h2>사용한 API 경로</h2><ul class="paths"><li><code>GET /api/v2/runs</code></li><li><code>GET /api/v2/models</code></li><li><code>GET /api/v2/categories</code></li><li><code>GET /api/v2/categories/{key}/citations</code></li><li><code>GET /api/v2/categories/{key}/graph</code></li><li><code>GET /api/v2/categories/{key}/rankings</code></li></ul><p>방법론 버전 ${esc(site.methodology ?? '미상')}. 원시 응답은 공개하지 않고 요약만 씁니다.</p>${stamp(site.week)}</section></main>`,
  });
}

export function render404(site) {
  return layout(site, {
    path: '/404',
    title: `없는 페이지 | ${SITE_NAME}`,
    description: '찾는 페이지가 없습니다.',
    og: '/og/home.png',
    body: '<main class="page"><h1>그 블록은 탑에 없습니다</h1><p><a href="/#categories">분야 목록에서 다시 찾기</a></p></main>',
  });
}
