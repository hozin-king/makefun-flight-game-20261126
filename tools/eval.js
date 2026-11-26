// One-off CDP evaluate helper: node eval.js <url> <js-expression>
// Opens the URL in the existing tab (or creates one), evaluates, prints the result.
const url = process.argv[2];
const expr = process.argv[3];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const list0 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  let page = list0.find((t) => t.type === 'page' && t.url === url);
  if (!page) {
    const created = await fetch(`http://127.0.0.1:9222/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).then((r) => r.json()).catch(() => null);
    const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
    page = (created && created.webSocketDebuggerUrl ? created : list.find((t) => t.type === 'page' && t.url === url)) || list.find((t) => t.type === 'page');
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  if (page.url !== url) await send('Page.navigate', { url });
  await sleep(2500);
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(r.result?.result?.value, null, 1) ?? JSON.stringify(r.result));
  ws.close(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
