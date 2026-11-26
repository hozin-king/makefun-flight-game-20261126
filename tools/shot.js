// Minimal CDP screenshot driver (Node 24, no deps): navigates to a URL, waits for
// window.__shotReady === true (or a timeout), captures a JPEG screenshot.
// Usage: node shot.js <url> <out.jpg> [width] [height] [waitMs]
const url = process.argv[2];
const out = process.argv[3];
const width = Number(process.argv[4] || 1280);
const height = Number(process.argv[5] || 800);
const waitMs = Number(process.argv[6] || 30000);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // Prefer a tab that ALREADY shows the URL (e.g. Chrome was launched with it
  // in argv): a fresh tab created via /json/new trips the Local Network Access
  // block when its navigation is initiated by the DevTools client.
  const list0 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  let page = list0.find((t) => t.type === 'page' && t.url === url);
  if (!page) {
    const created = await fetch(`http://127.0.0.1:9222/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).then((r) => r.json()).catch(() => null);
    const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
    page = (created && created.webSocketDebuggerUrl ? created : list.find((t) => t.type === 'page' && t.url === url)) || list.find((t) => t.type === 'page');
  }
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    else if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r.result?.result?.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.bringToFront').catch(() => {});
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  // Always (re)load the page: a tab that already shows this URL may hold code from
  // before the latest edit, and its __shotReady would already be true.
  await send('Page.navigate', { url });
  await sleep(800);
  const t0 = Date.now();
  let ready = false, lastErr = '';
  while (Date.now() - t0 < waitMs) {
    await sleep(500);
    try {
      ready = await evalJs('window.__shotReady === true');
      if (ready) break;
      lastErr = await evalJs('(window.__shotError || "")') || '';
      if (lastErr) break;
    } catch { /* page still loading */ }
  }
  if (!ready) {
    const state = await evalJs('document.readyState');
    console.error(`NOT READY after ${Date.now() - t0}ms (readyState=${state}, err=${lastErr})`);
    process.exitCode = 2;
  }
  await sleep(300);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  const b64 = shot.result?.data;
  if (!b64) { console.error('no screenshot data'); process.exit(1); }
  const { writeFileSync } = await import('node:fs');
  writeFileSync(out, Buffer.from(b64, 'base64'));
  console.log(`saved ${out} (${Buffer.from(b64, 'base64').length} bytes) ready=${ready}`);
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
