// 6개 화면 폭과 대표 4개 탭에서 첫 화면을 실측해 docs/phone-check.md, docs/phone-layout.md, 스크린샷을 만든다.
// 사용: npm run check-phone (macOS Chrome 필요). 하나라도 실패하면 종료 코드 1.
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server.mjs';
import { ensureWebSocket, withPage } from './cdp.mjs';

await ensureWebSocket();

const ROOT = new URL('../', import.meta.url);
const DOCS = new URL('docs/', ROOT);
const WIDTHS = [320, 360, 390, 430, 768, 1280];
const HEIGHT = 844;
const SHOTS = [320, 390, 1280];

// 페이지 안에서 실행한다.
function measure() {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const buttons = [...document.querySelectorAll('button, input[type=search], .tabs a, .top a')].filter(visible);
  const heights = buttons.map((el) => ({ name: el.textContent.trim() || el.id, h: el.getBoundingClientRect().height }));
  let minFont = { size: Infinity, text: '' };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent.trim();
    const el = walker.currentNode.parentElement;
    if (!text || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName) || !visible(el)) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < minFont.size) minFont = { size, text: text.slice(0, 30) };
  }
  // 블록: 누르는 높이, 글자가 블록·탑 밖으로 잘리지 않는지.
  const blocks = [...document.querySelectorAll('.jenga-block')];
  const clipped = [];
  for (const block of blocks) {
    const b = block.getBoundingClientRect();
    const t = block.closest('.tower').getBoundingClientRect();
    const out = b.left < t.left - 0.5 || b.right > t.right + 0.5;
    // 기울어진 층은 외접 사각형이 1~2px 커진다.
    const slack = block.closest('.tilted') ? 2 : 0.5;
    const spill = [...block.querySelectorAll('.domain, .tag, .off')].filter(visible).some((el) => {
      const r = el.getBoundingClientRect();
      return el.scrollWidth > el.clientWidth + 1 || r.left < b.left - slack || r.right > b.right + slack || r.top < b.top - slack || r.bottom > b.bottom + slack;
    });
    if (out || spill) clipped.push(block.dataset.toggle);
  }
  const primary = document.querySelector('#controls .primary');
  const box = primary?.getBoundingClientRect();
  return {
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    shortest: heights.sort((a, b) => a.h - b.h)[0],
    minFont,
    blocks: { count: blocks.length, minHeight: Math.min(...blocks.map((el) => el.offsetHeight)), clipped },
    primary: box ? { top: box.top + scrollY, bottom: box.bottom + scrollY } : null,
  };
}

function layout() {
  // [이름, 위치를 재는 선택자, 글자 크기·굵기를 재는 대표 글자]
  const targets = [
    ['상단 바', '.top', '.brand'],
    ['제목', '.masthead h1', '.masthead h1'],
    ['상황 한 줄', '#situation', '#situation'],
    ['대표 사례 탭', '.tabs', '.tabs a[aria-current]'],
    ['선두 숫자', '#leader', '#leader .lead-num'],
    ['젠가 탑', '#tower .tower', '#tower .jenga-block'],
    ['핵심 빼기 버튼', '#controls .primary', '#controls .primary'],
    ['칩', '#controls .presets', '#controls .chip'],
    ['되돌리기·초기화', '#controls .history', '#controls .history button'],
    ['판정 문장', '#verdict', '#verdict p'],
  ];
  return targets.map(([name, sel, textSel]) => {
    const r = document.querySelector(sel)?.getBoundingClientRect();
    if (!r) return { name, sel };
    const text = document.querySelector(textSel);
    const s = text && getComputedStyle(text);
    return { name, sel, y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height), font: s ? `${parseFloat(s.fontSize)}px` : '-', weight: s ? s.fontWeight : '-' };
  });
}

const round = (n) => Math.round(n * 10) / 10;

function judge(label, m) {
  return {
    label,
    cells: [
      [m.scrollWidth <= m.innerWidth, `${m.scrollWidth} ≤ ${m.innerWidth}`],
      [m.shortest.h >= 44, `최소 ${round(m.shortest.h)}px (${m.shortest.name})`],
      [m.minFont.size >= 11.995, `최소 ${round(m.minFont.size)}px (${m.minFont.text})`],
      [Boolean(m.primary) && m.primary.bottom <= HEIGHT, m.primary ? `y ${round(m.primary.top)}~${round(m.primary.bottom)}` : '버튼 없음'],
      [
        m.blocks.count > 0 && m.blocks.minHeight >= 44 && !m.blocks.clipped.length,
        `${m.blocks.count}개, 최소 ${m.blocks.minHeight}px, 잘림 ${m.blocks.clipped.join(', ') || '없음'}`,
      ],
    ],
  };
}

execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: fileURLToPath(ROOT), stdio: 'inherit' });
const server = createApp();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const rows = [];
let after;
let points;
const tabRows = [];

try {
  await mkdir(DOCS, { recursive: true });
  await withPage(async (page) => {
    const open = async (width) => {
      await page.send('Emulation.setDeviceMetricsOverride', { width, height: HEIGHT, deviceScaleFactor: 1, mobile: width < 960 });
      const loaded = page.once('Page.loadEventFired');
      await page.send('Page.navigate', { url: `${origin}/` });
      await loaded;
      await page.evaluate('document.fonts.ready.then(() => true)');
      // 모듈 스크립트가 버튼을 살린 뒤에 잰다.
      await page.evaluate(`new Promise((done, fail) => { let n = 0; const wait = () => document.documentElement.classList.contains('js') ? requestAnimationFrame(() => done()) : ++n > 200 ? fail(new Error('app.js 가 실행되지 않았습니다')) : setTimeout(wait, 25); wait(); })`);
    };
    const shot = async (name) => {
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(new URL(name, DOCS), Buffer.from(data, 'base64'));
    };

    for (const width of WIDTHS) {
      await open(width);
      rows.push(judge(`${width}px`, await page.evaluate(`(${measure})()`)));
      if (SHOTS.includes(width)) await shot(`w${width}.png`);
    }

    // CSS 전환(0.3초)이 끝난 뒤에 잰다.
    const settle = () => new Promise((r) => setTimeout(r, 400));
    for (const width of [320, 390]) {
      await open(width);
      const count = await page.evaluate(`document.querySelectorAll('[data-tab]').length`);
      for (let i = 0; i < count; i += 1) {
        const label = await page.evaluate(`(() => { const t = document.querySelectorAll('[data-tab]')[${i}]; t.click(); return t.textContent; })()`);
        await settle();
        tabRows.push(judge(`${width}px ${label}`, await page.evaluate(`(${measure})()`)));
        await page.evaluate(`document.querySelector('#controls .primary').click()`);
        await settle();
        tabRows.push(judge(`${width}px ${label} 제거 후`, await page.evaluate(`(${measure})()`)));
      }
    }

    await open(390);
    points = await page.evaluate(`(${layout})()`);
    const before = await page.evaluate(`document.querySelector('#verdict').textContent`);
    await page.evaluate(`document.querySelector('#controls .primary').click()`);
    await settle();
    after = {
      before,
      verdict: await page.evaluate(`document.querySelector('#verdict').textContent`),
      metrics: judge('390px 블록 제거 후', await page.evaluate(`(${measure})()`)),
    };
    await shot('phone2.png');
  });
} finally {
  server.close();
}

const HEAD = '| 화면 | ① 가로 넘침 없음 | ② 버튼 ≥44px | ③ 글자 ≥12px | ④ 빼기 버튼 y≤844 | ⑤ 블록 ≥44px·잘림 없음 |\n|---|---|---|---|---|---|\n';
const line = (r) => `| ${r.label} | ${r.cells.map(([ok, text]) => `${ok ? '통과' : '**실패**'} · ${text.replaceAll('|', '/')}`).join(' | ')} |`;
const all = [...rows, ...tabRows, after.metrics].flatMap((r) => r.cells);
const passed = rows.flatMap((r) => r.cells).filter(([ok]) => ok).length;
const stamp = new Date().toISOString().slice(0, 10);

await writeFile(
  new URL('phone-check.md', DOCS),
  `# 6폭 모바일 실측\n\n\`npm run check-phone\` 자동 생성 (${stamp}). Chrome headless, 화면 높이 ${HEIGHT}px, 대상 \`/\`.\n\n결과: **${passed}/${rows.length * 5}칸 통과**\n\n${HEAD}${rows.map(line).join('\n')}\n\n## 대표 4개 탭 (320px·390px, 빼기 전후)\n\n${HEAD}${tabRows.map(line).join('\n')}\n\n## 첫 출처를 뺀 뒤 (390px)\n\n${HEAD}${line(after.metrics)}\n\n- 누르기 전: ${after.before}\n- 누른 뒤: ${after.verdict}\n\n스크린샷: [320px](w320.png) · [390px](w390.png) · [1280px](w1280.png) · [블록 제거 후](phone2.png)\n`,
);
await writeFile(
  new URL('phone-layout.md', DOCS),
  `# 390×844 요소 좌표\n\n\`npm run check-phone\` 자동 생성 (${stamp}). 단위 CSS px, 위에서부터는 문서 위 끝 기준. 글자·굵기는 그 요소의 대표 글자 값.\n\n| 순서 | 무엇 | 선택자 | 위에서부터 | 높이 | 폭 | 글자 | 굵기 |\n|---|---|---|---|---|---|---|---|\n${points
    .map((p, i) => (p.w === undefined ? `| ${i + 1} | ${p.name} | \`${p.sel}\` | 없음 | | | | |` : `| ${i + 1} | ${p.name} | \`${p.sel}\` | ${p.y} | ${p.h} | ${p.w} | ${p.font} | ${p.weight} |`))
    .join('\n')}\n`,
);

const tabPassed = tabRows.flatMap((r) => r.cells).filter(([ok]) => ok).length;
console.log(`${passed}/${rows.length * 5}칸 통과, 탭 ${tabPassed}/${tabRows.length * 5}, 블록 제거 후 ${after.metrics.cells.filter(([ok]) => ok).length}/5`);
if (all.some(([ok]) => !ok)) {
  for (const r of [...rows, ...tabRows, after.metrics]) console.log(line(r));
  process.exitCode = 1;
}
