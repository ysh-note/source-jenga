// Chrome headless 를 DevTools Protocol 로 조작하는 최소 도구 (og.mjs, check-phone.mjs 공용). 외부 패키지 없음.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** Node 20 은 WebSocket 이 실험 기능이라 플래그를 붙여 한 번 다시 실행한다. */
export function ensureWebSocket() {
  if (globalThis.WebSocket) return;
  const child = spawn(process.execPath, ['--experimental-websocket', ...process.argv.slice(1)], { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 1));
  return new Promise(() => {});
}

function devtoolsPort(proc) {
  return new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error('Chrome 시작 시간 초과')), 20_000);
    const fail = (err) => {
      clearTimeout(timer);
      reject(err);
    };
    proc.on('error', (err) => fail(new Error(`Chrome 실행 실패 (${CHROME}): ${err.message}`)));
    proc.on('exit', (code) => fail(new Error(`Chrome 이 바로 종료됐습니다 (${code})`)));
    proc.stderr.on('data', (chunk) => {
      log += chunk;
      const match = log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (!match) return;
      clearTimeout(timer);
      resolve(Number(match[1]));
    });
  });
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const pending = new Map();
    const waiters = [];
    let id = 0;
    ws.addEventListener('error', () => reject(new Error('DevTools 연결 실패')));
    ws.addEventListener('message', ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.id) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(`${p.method}: ${msg.error.message}`));
        else p?.resolve(msg.result);
        return;
      }
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].method === msg.method) waiters.splice(i, 1)[0].resolve(msg.params);
      }
    });
    ws.addEventListener('close', () => {
      for (const p of pending.values()) p.reject(new Error('DevTools 연결이 끊겼습니다'));
    });

    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        id += 1;
        pending.set(id, { method, resolve: res, reject: rej });
        ws.send(JSON.stringify({ id, method, params }));
      });
    const once = (method) => new Promise((res) => waiters.push({ method, resolve: res }));
    const evaluate = async (expression) => {
      const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description ?? out.exceptionDetails.text);
      return out.result.value;
    };
    ws.addEventListener('open', () => resolve({ send, once, evaluate }));
  });
}

/** 브라우저 하나와 탭 하나를 연 뒤 fn(page) 를 실행하고 정리한다. */
export async function withPage(fn) {
  const profile = await mkdtemp(join(tmpdir(), 'jenga-chrome-'));
  const proc = spawn(
    CHROME,
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  try {
    const port = await devtoolsPort(proc);
    const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
    const page = await connect((await res.json()).webSocketDebuggerUrl);
    await page.send('Page.enable');
    return await fn(page);
  } finally {
    const exited = new Promise((r) => (proc.exitCode === null ? proc.once('exit', r) : r()));
    proc.kill();
    await exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
