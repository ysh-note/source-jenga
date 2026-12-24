// 모든 페이지의 og:image PNG(1200x630)를 public/og/ 에 만든다. 사용: npm run og (macOS Chrome 필요)
// 먼저 빌드하고 dist 의 HTML 이 실제로 가리키는 경로를 그대로 만들기 때문에 404 가 남지 않는다.
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ensureWebSocket, withPage } from './cdp.mjs';

await ensureWebSocket();

const ROOT = new URL('../', import.meta.url);
const DIST = new URL('dist/', ROOT);
const OUT = new URL('public/og/', ROOT);
// 다 만든 뒤에 바꿔 넣는다. 중간에 실패해도 기존 public/og 는 남는다.
const TMP = new URL('public/.og-tmp/', ROOT);
const OLD = new URL('public/.og-old/', ROOT);
const build = () => execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: fileURLToPath(ROOT), stdio: 'inherit' });

const unescape = (s) =>
  s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

async function collectCards() {
  const cards = new Map();
  const files = (await readdir(DIST, { recursive: true })).filter((f) => f.endsWith('.html')).sort();
  // 404 는 첫 화면 이미지를 빌려 쓰므로 index.html 의 내용이 우선한다.
  files.sort((a, b) => (b === 'index.html') - (a === 'index.html'));
  for (const file of files) {
    const html = await readFile(new URL(file.split('/').map(encodeURIComponent).join('/'), DIST), 'utf8');
    const meta = (name) => unescape(html.match(new RegExp(`property="og:${name}" content="([^"]*)"`))?.[1] ?? '');
    const path = new URL(meta('image')).pathname;
    const name = decodeURIComponent(path).replace(/^\/og\//, '');
    if (!cards.has(name)) cards.set(name, { title: meta('title').split(' | ')[0], description: meta('description') });
  }
  return cards;
}

const TEMPLATE = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:#FAF9F6;color:#111111;font-family:"Pretendard Variable",Pretendard,-apple-system,"Apple SD Gothic Neo",sans-serif;font-variant-numeric:tabular-nums;word-break:keep-all;overflow-wrap:anywhere;padding:60px 72px}
.site{font-size:30px;font-weight:800;padding-bottom:20px;border-bottom:2px solid #111111}
h1{width:760px;font-size:56px;line-height:1.3;margin-top:44px;max-height:220px;overflow:hidden}
p{width:760px;font-size:28px;line-height:1.55;color:#5E5A53;margin-top:24px;max-height:130px;overflow:hidden}
.tower{position:absolute;right:72px;bottom:64px;width:240px}
.tower i{display:block;height:44px;margin-top:6px;background:#EAE2D3;border:2px solid #C5B396;border-bottom:6px solid #B89B72}
.tower i:nth-child(3){transform:translateX(52px);background:#FCEBE8;border:3px solid #D9381E;border-bottom:6px solid #D9381E}
</style></head><body><div class="site">하나만 빼 보세요 · 출처 젠가</div><h1></h1><p></p><div class="tower"><i></i><i></i><i></i><i></i><i></i></div></body></html>`;

build();
const cards = await collectCards();
await rm(TMP, { recursive: true, force: true });

await withPage(async (page) => {
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  const { frameTree } = await page.send('Page.getFrameTree');
  await page.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: TEMPLATE });
  let done = 0;
  for (const [name, card] of cards) {
    await page.evaluate(
      `document.querySelector('h1').textContent=${JSON.stringify(card.title)};document.querySelector('p').textContent=${JSON.stringify(card.description)};`,
    );
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    const url = new URL(name.split('/').map(encodeURIComponent).join('/'), TMP);
    await mkdir(new URL('./', url), { recursive: true });
    await writeFile(url, Buffer.from(data, 'base64'));
    done += 1;
    if (done % 100 === 0) console.log(`  ${done}/${cards.size}`);
  }
});

await rm(OLD, { recursive: true, force: true });
await rename(OUT, OLD).catch((err) => {
  if (err.code !== 'ENOENT') throw err;
});
await rename(TMP, OUT);
await rm(OLD, { recursive: true, force: true });

console.log(`public/og/ 에 PNG ${cards.size}장 생성`);
build(); // 새 PNG 를 dist/og 로 복사한다.
