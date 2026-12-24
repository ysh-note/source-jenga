// dist/ 로컬 미리보기. 사용: npm run build && npm start
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('dist/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

/** 요청 경로를 dist 안의 파일 내용으로 바꾼다. 없거나 밖을 가리키면 null. */
export async function resolveFile(rawUrl, root = DIST) {
  let path;
  try {
    path = decodeURIComponent(rawUrl.split(/[?#]/)[0]).normalize('NFC');
  } catch {
    return null;
  }
  if (path.includes('\0')) return null;
  const base = resolve(root);
  const target = resolve(join(base, path));
  if (target !== base && !target.startsWith(base + sep)) return null;
  // 브랜드·도메인 폴더 이름에 점이 있으므로 확장자 유무와 상관없이 차례로 찾는다.
  for (const file of [target, join(target, 'index.html'), `${target}.html`]) {
    try {
      return { body: await readFile(file), type: TYPES[extname(file)] ?? 'application/octet-stream' };
    } catch (err) {
      if (!['ENOENT', 'EISDIR', 'ENOTDIR', 'ENAMETOOLONG'].includes(err.code)) throw err;
    }
  }
  return null;
}

export function createApp(root = DIST) {
  return createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end();
      let found = await resolveFile(req.url, root);
      const code = found ? 200 : 404;
      found ??= await resolveFile('/404.html', root);
      res.writeHead(code, { 'Content-Type': found?.type ?? TYPES['.txt'], 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : (found?.body ?? '404'));
    } catch (err) {
      console.error(err.message);
      res.writeHead(500).end();
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3300);
  createApp().listen(port, () => console.log(`http://localhost:${port}`));
}
