// 1280×720 시연 영상(docs/demo.mp4)과 자막(docs/demo.srt)을 만든다.
// 사용: node scripts/record-demo.mjs  (macOS Chrome, ffmpeg, ffprobe 필요. Node 20+)
// 음성은 cutaway 의 MeloTTS(KR)를 먼저 쓰고, 실패하면 macOS say -v Yuna 로 바꾼다.
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApp } from '../server.mjs';
import { ensureWebSocket, withPage } from './cdp.mjs';

await ensureWebSocket();

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const TMP = join(ROOT, '.cache', 'demo-tmp');
const DOCS = join(ROOT, 'docs');
const TTS = process.env.CUTAWAY_TTS || '';

const W = 1280;
const H = 720;
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
const DESKTOP = { width: W, height: H, deviceScaleFactor: 1, mobile: false };
const LEAD = 0.25; // 씬 시작 뒤 음성이 나오기까지
const TAIL = 0.35;
const MIN_TOTAL = 45;
const MAX_TOTAL = 55;

// 각 줄: [자막, 읽는 글]
const SCENES = [
  {
    title: '블록 하나를 빼면',
    note: '부동산 관리업체 · 4주 답변 수 기준',
    lines: [
      ['AI가 뽑은 1위, 출처 하나를 빼도 버틸까요?', '에이아이가 뽑은 일 위, 출처 하나를 빼도 버틸까요?'],
      ['부동산 관리업체 1위 하우스맨은 자사 홈페이지에 기댑니다.', '부동산 관리업체 일 위 하우스맨은 자사 홈페이지에 기댑니다.'],
      ['그 블록을 빼면 51건이 18건이 되고, CBRE Korea가 1위입니다.', '그 블록을 빼면 오십일 건이 십팔 건이 되고, 씨비알이 코리아가 일 위입니다.'],
    ],
  },
  {
    title: '뺀 뒤에 이어서',
    note: '근거 확인 · 다시 묻기 · 공유 · 검증함',
    lines: [
      ['아래에는 새 1위의 독립 출처가 나옵니다.', '아래에는 새 일 위의 독립 출처가 나옵니다.'],
      ['뺀 출처를 제외하고 다시 묻는 질문을 복사하고,', '뺀 출처를 제외하고 다시 묻는 질문을 복사하고,'],
      ['이 상태를 공유하거나 검증함에 담습니다.', '이 상태를 공유하거나 검증함에 담습니다.'],
    ],
  },
  {
    title: '다른 분야에서도',
    note: '신용카드 · 조경 및 정원관리',
    lines: [
      ['신용카드는 banksalad.com 하나를 빼면', '신용카드는 뱅크샐러드 닷컴 하나를 빼면'],
      ['두 카드가 26건으로 공동 1위가 됩니다.', '두 카드가 이십육 건으로 공동 일 위가 됩니다.'],
      ['조경에서는 자사, 재인용 칩으로 묶어서 빼고 되돌립니다.', '조경에서는 자사, 재인용 칩으로 묶어서 빼고 되돌립니다.'],
    ],
  },
  {
    title: '80개 분야 실측',
    note: '',
    lines: [
      ['80개 분야 중 단독 1위 72곳, 그중 37곳이 출처 하나에 뒤집힙니다.', '팔십 개 분야 중 단독 일 위 칠십이 곳, 그중 삼십칠 곳이 출처 하나에 뒤집힙니다.'],
      ['네이버 블로그 인용률은 검색형 AI 64.6%, API AI 0%.', '네이버 블로그 인용률은 검색형 에이아이 육십사 점 육 퍼센트, 에이피아이 에이아이 영 퍼센트.'],
      ['계산 방법과 URL 120건 점검 결과도 공개합니다.', '계산 방법과 유알엘 백이십 건 점검 결과도 공개합니다.'],
    ],
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] });
const seconds = (file) =>
  Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());

// ---------- 음성 ----------

async function narrate() {
  const spoken = SCENES.map((s) => s.lines.map((l) => l[1]).join(' '));
  try {
    const { synthPlan } = await import(pathToFileURL(TTS).href);
    const items = spoken.map((text, i) => ({ id: `s${i}`, parts: [{ lang: 'ko', text }] }));
    const { clips } = await synthPlan(items, { voices: { ko: { provider: 'melo', voice: 'KR' } } }, join(TMP, 'tts'));
    return { engine: 'MeloTTS KR', files: items.map((item) => clips[item.id].file) };
  } catch (err) {
    console.warn(`MeloTTS 를 쓸 수 없어 say -v Yuna 로 바꿉니다: ${err.message.split('\n')[0]}`);
    const files = spoken.map((text, i) => {
      const file = join(TMP, `say-${i}.aiff`);
      run('say', ['-v', 'Yuna', '-o', file, text]);
      return file;
    });
    return { engine: 'say Yuna', files };
  }
}

/** 전체 길이가 45~55초를 벗어나면 말 빠르기나 여백으로 맞춘다. */
function pace(speech) {
  const sum = speech.reduce((a, b) => a + b, 0);
  const fixed = SCENES.length * (LEAD + TAIL);
  let tempo = 1;
  let pad = 0;
  if (sum + fixed > MAX_TOTAL - 1) tempo = sum / (MAX_TOTAL - 2 - fixed);
  else if (sum + fixed < MIN_TOTAL + 2) pad = (MIN_TOTAL + 3 - sum - fixed) / SCENES.length;
  if (tempo > 1.35) throw new Error(`대본이 너무 깁니다 (음성 ${sum.toFixed(1)}초). SCENES 를 줄이세요.`);
  return { tempo, speech: speech.map((s) => s / tempo), lengths: speech.map((s) => s / tempo + LEAD + TAIL + pad) };
}

// ---------- 페이지 조작 ----------

async function viewport(page, metrics) {
  await page.send('Emulation.setDeviceMetricsOverride', metrics);
}

async function open(page, url) {
  const loaded = page.once('Page.loadEventFired');
  await page.send('Page.navigate', { url });
  await loaded;
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.evaluate(
    `new Promise((done, fail) => { let n = 0; const wait = () => document.documentElement.classList.contains('js') ? done(true) : ++n > 200 ? fail(new Error('app.js 가 실행되지 않았습니다')) : setTimeout(wait, 25); wait(); })`,
  );
}

const grab = async (page) => (await page.send('Page.captureScreenshot', { format: 'png' })).data;

/** 화면 한 장. weight 는 씬에 남은 시간을 나눠 갖는 비율, dur 는 고정 길이(초). */
const hold = async (page, shots, weight, extra = {}) => shots.push({ png: await grab(page), weight, ...extra });

async function expectText(page, selector, ...words) {
  const text = await page.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
  const missing = words.filter((w) => !text.includes(w));
  if (missing.length) throw new Error(`${selector} 에 "${missing.join(', ')}" 이(가) 없습니다: ${text.slice(0, 200)}`);
}

async function center(page, selector) {
  const point = await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    let r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) { el.scrollIntoView({ block: 'center', behavior: 'instant' }); r = el.getBoundingClientRect(); }
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (!point) throw new Error(`누를 요소가 없습니다: ${selector}`);
  return point;
}

/** 누를 자리를 보여 주고 실제 마우스 이벤트로 누른 뒤, 전환 장면을 이어 담는다. */
async function click(page, shots, selector, extra = {}) {
  const point = await center(page, selector);
  shots.push({ png: await grab(page), dur: 0.45, tap: point, ...extra });
  await page.send('Animation.setPlaybackRate', { playbackRate: 0.2 });
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.send('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button: 'left', clickCount: 1 });
  }
  for (let i = 0; i < 8; i += 1) {
    shots.push({ png: await grab(page), dur: 0.05, ...extra });
    await sleep(120);
  }
  await page.send('Animation.setPlaybackRate', { playbackRate: 1 });
  await sleep(200);
}

/** selector 의 윗변이 화면 위에서 offset 떨어진 곳에 오도록 부드럽게 내린다. null 이면 맨 위. */
async function scrollTo(page, shots, selector, offset = 12) {
  const { from, to } = await page.evaluate(`(() => {
    const sel = ${JSON.stringify(selector)};
    const el = sel && document.querySelector(sel);
    if (sel && !el) return { from: null, to: null };
    const max = document.documentElement.scrollHeight - innerHeight;
    return { from: scrollY, to: el ? Math.max(0, Math.min(max, el.getBoundingClientRect().top + scrollY - ${offset})) : 0 };
  })()`);
  if (to === null) throw new Error(`스크롤할 요소가 없습니다: ${selector}`);
  const steps = 14;
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    await page.evaluate(`new Promise((done) => { scrollTo({ top: ${from + (to - from) * ease}, behavior: 'instant' }); requestAnimationFrame(() => done(true)); })`);
    shots.push({ png: await grab(page), dur: 1 / 20 });
  }
}

/** id 가 없는 섹션을 제목으로 찾아 표시해 둔다. */
async function mark(page, heading, id) {
  const ok = await page.evaluate(`(() => {
    const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.includes(${JSON.stringify(heading)}));
    if (h) h.closest('section').id = ${JSON.stringify(id)};
    return Boolean(h);
  })()`);
  if (!ok) throw new Error(`"${heading}" 제목이 없습니다`);
  return `#${id}`;
}

async function capture(page, origin) {
  const scenes = SCENES.map(() => []);
  await page.send('Animation.enable');
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  // 복사 토스트를 보여 주려면 클립보드 권한이 필요하다. 지원하지 않으면 아래에서 경고만 낸다.
  await page.send('Browser.grantPermissions', { origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {});

  // 씬 1: 첫 화면에서 핵심 블록 빼기
  let s = scenes[0];
  await viewport(page, PHONE);
  await open(page, `${origin}/`);
  await expectText(page, '.jenga-block[data-toggle="houseman.co.kr"] .tag', '1위 자사');
  await hold(page, s, 3, { stat: '1위는 하우스맨' });
  await hold(page, s, 2.5, { stat: 'houseman.co.kr · 1위 자사', tap: await center(page, '.jenga-block[data-toggle="houseman.co.kr"]') });
  await click(page, s, '#controls .primary');
  await expectText(page, '#leader', 'CBRE Korea', '33', '하우스맨 51', '18');
  await hold(page, s, 4, { stat: '하우스맨 51 → 18' });

  // 씬 2: 근거, 다시 묻기, 공유, 검증함
  s = scenes[1];
  await scrollTo(page, s, '#after');
  await expectText(page, '#after h3', 'CBRE Korea의 독립 출처');
  await hold(page, s, 3, { stat: 'CBRE Korea의 독립 출처' });
  await scrollTo(page, s, '#after .actions', 420);
  await click(page, s, '#after [data-copy]');
  const toast = await page.evaluate(`document.querySelector('#toast').textContent`);
  if (!toast.includes('복사했습니다')) console.warn(`복사 토스트 대신 다른 안내가 나왔습니다: ${toast}`);
  await hold(page, s, 2.5, { stat: '다시 묻기' });
  await click(page, s, '#after [data-share]');
  await hold(page, s, 1.5, { stat: '상태 공유' });
  await click(page, s, '#after [data-save]');
  await hold(page, s, 1.5, { stat: '내 검증함' });

  // 씬 3: 신용카드 공동 1위, 조경 칩
  s = scenes[2];
  await scrollTo(page, s, null);
  await click(page, s, '[data-tab="services-financial-creditcards"]');
  await hold(page, s, 1, { stat: '신용카드' });
  await expectText(page, '#controls .primary', '빼면 역전', 'banksalad.com');
  await click(page, s, '#controls .primary');
  await expectText(page, '#leader', '공동 1위', '신한카드 Deep Oil', '하나 트래블로그', '26');
  await hold(page, s, 3, { stat: '공동 1위 · 26건' });
  await click(page, s, '[data-tab="services-home-landscaping"]');
  await click(page, s, '#controls [data-preset="abcjogyeong.co.kr"]', { stat: '조경 · 칩' });
  await hold(page, s, 1, { stat: '자사 빼기' });
  await click(page, s, '#controls [data-preset="genrank.com"]', { stat: '조경 · 칩' });
  await hold(page, s, 1, { stat: '자사 + 재인용' });
  await click(page, s, '#controls [data-preset="abcjogyeong.co.kr"]', { stat: '조경 · 칩' });
  await hold(page, s, 1, { stat: '다시 눌러 해제' });

  // 씬 4: 데스크톱, 전체 실측과 방법
  s = scenes[3];
  await viewport(page, DESKTOP);
  await open(page, `${origin}/`);
  await hold(page, s, 1.2);
  await scrollTo(page, s, '.models', 8);
  await hold(page, s, 1.2);
  const facts = await mark(page, '분야를 실제로', 'demo-facts');
  await expectText(page, facts, '37/72', '12/27', '72/80', '64.6%', '0.0%');
  await scrollTo(page, s, facts, 8);
  await hold(page, s, 3.5);
  await open(page, `${origin}/how`);
  await hold(page, s, 1);
  const urls = await mark(page, '외부 점검', 'demo-urls');
  await expectText(page, urls, '120건');
  await scrollTo(page, s, urls, 8);
  await hold(page, s, 2);
  return scenes;
}

// ---------- 시간 배분과 합성 ----------

/** 씬마다 고정 장면을 빼고 남은 시간을 weight 로 나눈다. 시각은 영상 전체 기준. */
function schedule(scenes, lengths) {
  const spans = [];
  const starts = [];
  let t = 0;
  scenes.forEach((shots, i) => {
    const fixed = shots.reduce((a, x) => a + (x.dur ?? 0), 0);
    const weights = shots.reduce((a, x) => a + (x.weight ?? 0), 0);
    const length = Math.max(lengths[i], fixed + weights * 0.3);
    starts.push({ start: t, length });
    let stat = '';
    for (const shot of shots) {
      const dur = shot.dur ?? ((length - fixed) * shot.weight) / weights;
      stat = shot.stat ?? stat;
      spans.push({ ...shot, stat, scene: i, start: t, end: t + dur });
      t += dur;
    }
  });
  return { spans, starts, total: t };
}

function subtitles(starts, speech) {
  return SCENES.flatMap((scene, i) => {
    const chars = scene.lines.reduce((a, l) => a + l[1].length, 0);
    let at = starts[i].start + LEAD;
    return scene.lines.map(([text, spoken], n) => {
      const end = at + (speech[i] * spoken.length) / chars;
      const cue = { text, start: at, end: n === scene.lines.length - 1 ? starts[i].start + starts[i].length : end };
      at = end;
      return cue;
    });
  });
}

const srtTime = (s) => {
  const ms = Math.round(s * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

const STAGE = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>
*{box-sizing:border-box;margin:0}
body{width:${W}px;height:${H}px;overflow:hidden;background:#FAF9F6;color:#111111;font-family:"Pretendard Variable",Pretendard,"Apple SD Gothic Neo",sans-serif;font-variant-numeric:tabular-nums;word-break:keep-all}
#phone{position:absolute;left:150px;top:11px;width:332px;height:698px;padding:9px;background:#111111;border-radius:34px}
#screen{display:block;width:314px;height:680px;border-radius:26px}
#card{position:absolute;left:570px;right:80px;top:64px;bottom:48px;display:flex;flex-direction:column}
#kicker{font-size:18px;font-weight:800;padding-bottom:14px;border-bottom:2px solid #111111}
#title{font-size:52px;font-weight:800;letter-spacing:-.02em;margin-top:44px;line-height:1.2}
#note{font-size:20px;color:#5E5A53;margin-top:12px}
#stat{font-size:38px;font-weight:800;color:#B92C14;margin-top:44px;line-height:1.3}
#sub{margin-top:auto;border-top:2px solid #111111;padding-top:18px;min-height:150px;font-size:28px;font-weight:600;line-height:1.5}
#desk{display:none;position:absolute;inset:0;width:${W}px;height:${H}px}
#bar{display:none;position:absolute;left:0;right:0;bottom:0;padding:14px 40px;background:#111111;color:#FAF9F6;font-size:26px;font-weight:600;text-align:center}
#tap{display:none;position:absolute;width:40px;height:40px;margin:-20px 0 0 -20px;border:4px solid #D9381E;border-radius:50%}
body.desktop #phone,body.desktop #card{display:none}
body.desktop #desk,body.desktop #bar{display:block}
</style></head><body>
<div id="phone"><img id="screen" alt=""></div>
<div id="card"><p id="kicker"></p><p id="title"></p><p id="note"></p><p id="stat"></p><p id="sub"></p></div>
<img id="desk" alt=""><p id="bar"></p><div id="tap"></div>
</body></html>`;

// STAGE 안에서 실행한다.
const PAINT = `async (f) => {
  const $ = (id) => document.getElementById(id);
  document.body.className = f.desktop ? 'desktop' : '';
  const img = $(f.desktop ? 'desk' : 'screen');
  img.src = 'data:image/png;base64,' + f.png;
  await img.decode();
  for (const id of ['kicker', 'title', 'note', 'stat']) $(id).textContent = f[id];
  $('sub').textContent = f.sub;
  $('bar').textContent = f.sub;
  $('bar').style.visibility = f.sub ? 'visible' : 'hidden';
  const tap = $('tap');
  tap.style.display = f.tap ? 'block' : 'none';
  if (f.tap) {
    const r = img.getBoundingClientRect();
    const k = f.desktop ? 1 : r.width / ${PHONE.width};
    tap.style.left = r.x + f.tap.x * k + 'px';
    tap.style.top = r.y + f.tap.y * k + 'px';
  }
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
}`;

/** 자막이 바뀌는 시각에서 장면을 잘라 1280×720 PNG 로 만들고 ffmpeg concat 목록을 돌려준다. */
async function compose(stage, spans, cues) {
  await viewport(stage, { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const { frameTree } = await stage.send('Page.getFrameTree');
  await stage.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: STAGE });
  const list = [];
  let count = 0;
  let last;
  for (const span of spans) {
    const cuts = [span.start, ...cues.flatMap((c) => [c.start, c.end]).filter((t) => t > span.start && t < span.end), span.end].sort(
      (a, b) => a - b,
    );
    for (let i = 0; i < cuts.length - 1; i += 1) {
      const dur = cuts[i + 1] - cuts[i];
      if (dur <= 0.001) continue;
      const mid = cuts[i] + dur / 2;
      const scene = SCENES[span.scene];
      await stage.evaluate(
        `(${PAINT})(${JSON.stringify({
          png: span.png,
          tap: span.tap ?? null,
          desktop: span.scene === 3,
          kicker: `하나만 빼 보세요 · ${span.scene + 1}/${SCENES.length}`,
          title: scene.title,
          note: scene.note,
          stat: span.stat,
          sub: cues.find((c) => mid >= c.start && mid < c.end)?.text ?? '',
        })})`,
      );
      const name = `f${String((count += 1)).padStart(5, '0')}.png`;
      await writeFile(join(TMP, name), Buffer.from(await grab(stage), 'base64'));
      last = name;
      list.push(`file '${name}'`, `duration ${dur.toFixed(4)}`);
    }
  }
  list.push(`file '${last}'`); // concat 은 마지막 장을 한 번 더 적어야 길이가 지켜진다.
  const file = join(TMP, 'frames.txt');
  await writeFile(file, `${list.join('\n')}\n`);
  return file;
}

function encode(frames, voices, { starts, total }, tempo, out) {
  const chains = voices.map(
    (_, i) =>
      `[${i + 1}:a]aresample=48000,atempo=${tempo.toFixed(4)},adelay=${LEAD * 1000}:all=1,apad,atrim=0:${starts[i].length.toFixed(4)},asetpts=PTS-STARTPTS[a${i}]`,
  );
  const joined = `${voices.map((_, i) => `[a${i}]`).join('')}concat=n=${voices.length}:v=0:a=1[a]`;
  run('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', frames,
    ...voices.flatMap((file) => ['-i', file]),
    '-filter_complex', [...chains, joined, '[0:v]fps=30,format=yuv420p[v]'].join(';'),
    '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18',
    '-c:a', 'aac', '-b:a', '160k',
    '-t', total.toFixed(3), '-movflags', '+faststart', out,
  ]);
}

// ---------- 실행 ----------

await rm(TMP, { recursive: true, force: true });
await mkdir(TMP, { recursive: true });
let server;
try {
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: ROOT, stdio: 'inherit' });
  await mkdir(DOCS, { recursive: true });
  const voice = await narrate();
  const timing = pace(voice.files.map(seconds));

  server = createApp();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  await withPage(async (page) => {
    const scenes = await capture(page, origin);
    const plan = schedule(scenes, timing.lengths);
    const cues = subtitles(plan.starts, timing.speech);
    // 앱의 상태를 건드리지 않게 합성은 별도 브라우저에서 한다.
    const frames = await withPage((stage) => compose(stage, plan.spans, cues));
    encode(frames, voice.files, plan, timing.tempo, join(DOCS, 'demo.mp4'));
    await writeFile(
      join(DOCS, 'demo.srt'),
      cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n'),
    );
  });

  const length = seconds(join(DOCS, 'demo.mp4'));
  console.log(`docs/demo.mp4 ${length.toFixed(1)}초 (${voice.engine}), 자막 docs/demo.srt`);
  if (length < MIN_TOTAL || length > MAX_TOTAL) {
    console.error(`길이가 ${MIN_TOTAL}~${MAX_TOTAL}초를 벗어났습니다.`);
    process.exitCode = 1;
  }
} finally {
  server?.close();
  server?.closeAllConnections();
  await rm(TMP, { recursive: true, force: true });
}
