// Pilote l'application ouverte (port de débogage 9333) : attendre le serveur, ou mettre à jour pour de vrai.
const [action] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 60 && !target; i++) {
  try {
    const list = await (await fetch('http://127.0.0.1:9333/json')).json();
    target = list.find((t) => t.type === 'page' && t.url.startsWith('file:'));
  } catch {}
  if (!target) await sleep(1000);
}
if (!target) throw new Error('no page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0;
const pending = new Map();
ws.onmessage = ({ data }) => { const m = JSON.parse(data); pending.get(m.id)?.(m); pending.delete(m.id); };
const run = (expression) => new Promise((resolve, reject) => {
  const n = ++id;
  pending.set(n, (m) => m.result?.exceptionDetails ? reject(new Error(JSON.stringify(m.result.exceptionDetails.exception))) : resolve(m.result?.result?.value));
  ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
});
for (let i = 0; i < 60; i++) {
  const s = await run("window.api.invoke('get-server-status')").catch(() => null);
  if (s?.status === 'ready' || s?.status === 'backend-ready') { console.log('backend', s.status, s.serverPort); break; }
  await sleep(1000);
}
if (action === 'update') {
  await run("window.api.invoke('ready-to-check-updates').then(() => 1)");
  run("window.api.invoke('download-update').then(() => 1)").catch((e) => console.log('download', e.message));
  let s;
  for (let i = 0; i < 180; i++) {
    s = await run("window.api.invoke('get-update-state')");
    if (s.phase === 'ready' || s.phase === 'error') break;
    await sleep(1000);
  }
  console.log('update state', JSON.stringify(s));
  if (s.phase !== 'ready') process.exit(1);
  run("window.api.invoke('install-update').then(() => 1)").catch(() => {});
  await sleep(1500);
}
if (action === 'recording') { await run("window.api.invoke('recording-state', true).then(() => 1)"); await run("window.api.on('confirm-recording-close', () => window.api.invoke('recording-close-reply', 'asked')) && 1"); console.log('recording declared'); }
if (action === 'exit') { run("window.api.invoke('exit')").catch(() => {}); await sleep(500); }
process.exit(0);
