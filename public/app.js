// 젠가 조작, 공유 주소, 검증함, 검색. 그리기는 빌드와 같은 lib/render.mjs 를 쓴다.
import {
  afterHtml, alarmIcs, detailHtml, esc, excludeQuestion, isStale, parseDrop, playHtml, presetsHtml, rankingHtml, sourceTableHtml,
  leaderHtml, staleMessage, towerHtml, verdictHtml,
} from './lib/render.mjs';
import { simulateJenga } from './lib/jenga.mjs';

const $ = (sel) => document.querySelector(sel);
const BOX_KEY = 'sj-box';
const data = JSON.parse($('#jenga-data')?.textContent ?? 'null');
const main = $('main[data-category]');

document.documentElement.classList.add('js');

// 페이지를 만든 뒤에 2주가 지났을 수 있어 브라우저에서도 확인한다.
const { week } = document.body.dataset;
if (isStale(week, Date.now())) {
  const banner = $('#stale');
  const message = staleMessage(week);
  if (!banner.textContent.includes(message)) banner.textContent = `${message} ${banner.textContent.trim()}`;
  banner.hidden = false;
}

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ''), 3500);
}

// ---------- 젠가 ----------

let cat = data && main ? data.cats[main.dataset.category] : null;
let dropped = new Set();
let history = [];

function hydrate() {
  const undo = $('[data-undo]');
  if (undo) undo.disabled = !history.length;
}

// 같은 분야에서는 버튼을 새로 만들지 않고 상태만 옮겨야 CSS 전환이 이어진다.
function drawTower() {
  const tower = $('#tower .tower');
  if (tower?.dataset.key !== cat.key) {
    $('#tower').innerHTML = towerHtml(cat, dropped);
    return;
  }
  const next = document.createElement('div');
  next.innerHTML = towerHtml(cat, dropped);
  tower.setAttribute('aria-label', next.firstElementChild.getAttribute('aria-label'));
  const rows = next.querySelectorAll('.jenga-row');
  tower.querySelectorAll('.jenga-row').forEach((row, i) => (row.className = rows[i].className));
  const blocks = next.querySelectorAll('.jenga-block');
  tower.querySelectorAll('.jenga-block').forEach((block, i) => {
    for (const name of ['class', 'aria-pressed', 'aria-label']) block.setAttribute(name, blocks[i].getAttribute(name));
  });
}

function draw() {
  // 다시 그려도 키보드 위치를 잃지 않게 한다.
  const active = document.activeElement;
  const scope = active?.closest('#controls, #sources')?.id;
  const domain = active?.getAttribute('data-toggle');
  const preset = active?.getAttribute('data-preset');
  const wasUndo = Boolean(active?.hasAttribute('data-undo'));
  $('#leader').innerHTML = leaderHtml(cat, dropped);
  drawTower();
  $('#controls').innerHTML = presetsHtml(cat, dropped);
  $('#verdict').innerHTML = verdictHtml(cat, dropped);
  $('#ranking').innerHTML = rankingHtml(cat, dropped);
  $('#after').innerHTML = afterHtml(cat, dropped);
  $('#sources').innerHTML = sourceTableHtml(cat, dropped);
  hydrate();
  // 컨트롤은 새로 그려지므로 같은 칩·되돌리기(없으면 메인 버튼)에 초점을 돌려준다.
  if (scope === 'controls') {
    const undoBtn = wasUndo && $('#controls [data-undo]:not([disabled])');
    const same = preset && $(`#controls [data-preset="${CSS.escape(preset)}"]`);
    (undoBtn || same || $('#controls .primary'))?.focus({ preventScroll: true });
  } else if (scope === 'sources' && domain) $(`#sources [data-toggle="${CSS.escape(domain)}"]`)?.focus({ preventScroll: true });
}

function setDropped(next) {
  // 같은 상태를 다시 고르면 되돌리기 기록을 늘리지 않는다.
  if (next.size === dropped.size && [...next].every((d) => dropped.has(d))) return;
  history.push(dropped);
  dropped = next;
  draw();
  syncUrl();
}

function syncUrl() {
  if (location.pathname === '/') return;
  const url = new URL(location.href);
  if (dropped.size) url.searchParams.set('drop', [...dropped].join(','));
  else url.searchParams.delete('drop');
  window.history.replaceState(null, '', url);
}

function toggle(domain) {
  const next = new Set(dropped);
  if (!next.delete(domain)) next.add(domain);
  setDropped(next);
}

function togglePreset(list) {
  const on = list.every((d) => dropped.has(d));
  setDropped(on ? new Set([...dropped].filter((d) => !list.includes(d))) : new Set([...dropped, ...list]));
}

const categoryPath =() => `/c/${encodeURIComponent(cat.key)}`;

function shareUrl() {
  const url = new URL(categoryPath(), location.origin);
  return `${url.href}?drop=${[...dropped].map(encodeURIComponent).join(',')}`;
}

async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    const box = $('#after textarea');
    box.hidden = false;
    box.value = text;
    box.focus();
    box.select();
    toast('자동 복사가 막혀 있습니다. 아래 상자의 글을 직접 복사하세요.');
  }
}

// ---------- 다음 주 알림 ----------

function downloadAlarm() {
  const text = alarmIcs({ week: data.week, key: cat.key, name: cat.name, url: shareUrl(), dropped, now: Date.now() });
  const href = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href, download: `source-jenga-${cat.key}.ics` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
  toast('알림 파일을 받았습니다. 열어서 캘린더에 추가하세요.');
}

// ---------- 내 검증함 ----------

function readBox() {
  try {
    const list = JSON.parse(localStorage.getItem(BOX_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return null;
  }
}

function writeBox(list) {
  try {
    localStorage.setItem(BOX_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function save() {
  const list = readBox();
  const entry = {
    key: cat.key,
    name: cat.name,
    week: data.week,
    first: simulateJenga(cat.entities, cat.links).originalFirst.name,
    tied: simulateJenga(cat.entities, cat.links).wasTiedFirst,
    drop: [...dropped],
    savedAt: new Date().toISOString(),
  };
  if (!list || !writeBox([entry, ...list.filter((x) => x.key !== cat.key)].slice(0, 30))) {
    return toast('이 브라우저에서는 저장이 막혀 있습니다. "이 상태 공유" 주소를 보관하세요.');
  }
  toast('내 검증함에 담았습니다.');
  drawBox();
}

let boxRun = 0;
async function drawBox() {
  const run = ++boxRun;
  const list = readBox();
  // 상단 링크는 검증함 구역이 없는 페이지에도 있다.
  const link = $('#box-link');
  if (link) link.textContent = list?.length ? `내 검증함 (${list.length})` : '내 검증함';
  const box = $('#box');
  if (!box) return;
  if (!list) {
    box.innerHTML = '<p class="small">이 브라우저가 저장 공간을 막아 검증함을 쓸 수 없습니다.</p>';
    return;
  }
  if (!list.length) {
    box.innerHTML = '<p class="small">담은 항목이 없습니다.</p>';
    return;
  }
  // 저장한 목록은 먼저 보여 주고, 비교 결과는 목록을 받은 뒤에 채운다.
  const render = (index, pending, status) => {
    if (run === boxRun) box.innerHTML = `${status}${boxList(list, index, pending)}`;
  };
  render(null, '새 측정과 비교하는 중', '');
  try {
    render(await loadIndex(() => render(null, '새 측정과 비교하는 중', `<p>${SLOW_MESSAGE}</p>`)), '', '');
  } catch {
    render(null, '새 측정과 비교하지 못했습니다', failHtml());
  }
}

function boxList(list, index, pending) {
  return `<ul class="plain">${list
    .map((x) => {
      const now = index?.categories.find((c) => c.key === x.key);
      let note = pending || '새 측정과 비교하지 못했습니다';
      if (now) {
        if (index.week === x.week) note = '저장 후 새 측정 없음';
        else if (now.first === x.first) note = `${index.week} 주에도 ${now.tied ? '공동 1위' : '1위 유지'}`;
        else note = `1위 바뀜: ${x.first} → ${now.tied ? '공동 1위 ' : ''}${now.first} (${index.week} 주)`;
      }
      const drop = (x.drop ?? []).map(encodeURIComponent).join(',');
      return `<li><a href="/c/${encodeURIComponent(x.key)}?drop=${drop}">${esc(x.name)}</a><small>${esc(x.week)} 주 4주 답변 ${x.tied ? '공동 1위' : '1위'} ${esc(x.first)} · ${esc(note)}</small><button type="button" data-remove="${esc(x.key)}">지우기</button></li>`;
    })
    .join('')}</ul>`;
}

// ---------- 검색 ----------

const SLOW_MESSAGE = '분야 목록을 불러오는 중입니다. 연결이 느립니다.';
const failHtml = () =>
  `<p class="red">${navigator.onLine === false ? '인터넷 연결이 끊겨 분야 목록을 받지 못했습니다.' : '분야 목록을 불러오지 못했습니다.'}</p><button type="button" data-retry>다시 받기</button>`;

/** AbortSignal.timeout 이 없는 브라우저는 AbortController 로 같은 제한을 건다. */
function timeoutSignal(ms) {
  if (AbortSignal.timeout) return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

let indexPromise;
/** 10초에 끊고, 1.2초가 넘으면 onSlow 를 부른다. 실패한 요청은 버려서 "다시 받기"가 새로 요청한다. */
function loadIndex(onSlow) {
  indexPromise ??= fetch('/data/index.json', { signal: timeoutSignal(10_000) })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .catch((err) => {
      indexPromise = undefined;
      throw err;
    });
  const slow = onSlow && setTimeout(onSlow, 1200);
  return indexPromise.finally(() => clearTimeout(slow));
}

const fold = (v) => String(v ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, '');
const links = (items) =>
  `<ul class="catlist">${items.map((i) => `<li><a href="${esc(i.href)}">${esc(i.name)}<small>${esc(i.note ?? '')}</small></a></li>`).join('')}</ul>`;

let searchRun = 0;
async function search() {
  const run = ++searchRun;
  const out = $('#results');
  const q = fold($('#q').value);
  if (!q) {
    out.innerHTML = '';
    return;
  }
  let index;
  try {
    index = await loadIndex(() => {
      if (run === searchRun) out.innerHTML = `<p>${SLOW_MESSAGE}</p><p class="small">아래 전체 목록은 바로 쓸 수 있습니다.</p>`;
    });
  } catch {
    if (run === searchRun) out.innerHTML = failHtml();
    return;
  }
  if (run !== searchRun) return;
  const cats = index.categories
    .filter((c) => fold(`${c.name} ${c.parentName} ${c.key}`).includes(q))
    .map((c) => ({ ...c, note: `분야 · 4주 답변 ${c.tied ? '공동 1위' : '1위'} ${c.first}${c.firstRank ? ` · GenRank 공식 ${c.firstRank}위` : ''}` }));
  const brands = index.brands
    .filter((b) => fold(`${b.name} ${b.slug}`).includes(q))
    .map((b) => ({ ...b, note: `브랜드 · ${b.count}개 분야` }));
  const found = [...cats, ...brands].slice(0, 20);
  out.innerHTML = found.length
    ? links(found)
    : `<p>"${esc($('#q').value)}"에 맞는 분야나 브랜드가 없습니다. 블록 하나로 크게 뒤집히는 분야를 먼저 보세요.</p>${links(index.popular)}`;
}

// ---------- 이벤트 ----------

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-toggle], [data-preset], [data-reset], [data-undo], [data-copy], [data-share], [data-save], [data-ics], [data-remove], [data-retry], [data-tab]');
  if (!el) return;
  if (el.hasAttribute('data-retry')) {
    // 분야 페이지에는 검색창이 없다.
    if ($('#q')) search();
    return void drawBox();
  }
  if (el.hasAttribute('data-remove')) {
    writeBox((readBox() ?? []).filter((x) => x.key !== el.dataset.remove));
    return void drawBox();
  }
  if (!cat) return;
  if (el.hasAttribute('data-tab')) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    switchTab(el);
  } else if (el.hasAttribute('data-toggle')) toggle(el.getAttribute('data-toggle'));
  else if (el.hasAttribute('data-preset')) togglePreset(el.dataset.preset.split(','));
  else if (el.hasAttribute('data-reset')) setDropped(new Set());
  else if (el.hasAttribute('data-undo')) {
    if (!history.length) return;
    dropped = history.pop();
    draw();
    syncUrl();
  } else if (el.hasAttribute('data-copy')) copy(excludeQuestion(cat, dropped), '질문을 복사했습니다. 쓰던 AI에 붙여 넣으세요.');
  else if (el.hasAttribute('data-share')) copy(shareUrl(), '이 상태의 주소를 복사했습니다.');
  else if (el.hasAttribute('data-save')) save();
  else if (el.hasAttribute('data-ics')) downloadAlarm();
});

function switchTab(tab) {
  cat = data.cats[tab.dataset.tab];
  dropped = new Set();
  history = [];
  main.dataset.category = cat.key;
  for (const t of document.querySelectorAll('[data-tab]')) t.removeAttribute('aria-current');
  tab.setAttribute('aria-current', 'true');
  $('#situation').textContent = tab.dataset.situation;
  $('#stage').innerHTML = playHtml(cat, dropped);
  $('#detail').innerHTML = detailHtml({ week: data.week }, cat, dropped);
  hydrate();
}

$('#q')?.addEventListener('input', search);

if (cat) {
  dropped = parseDrop(cat, new URLSearchParams(location.search).get('drop'));
  draw();
}
drawBox();
// 검증함 구역은 스크립트가 켜진 뒤에 보이므로 #box-section 으로 들어온 경우 다시 옮긴다.
if (location.hash === '#box-section') $('#box-section')?.scrollIntoView();
