// 승인형 AI 비서 - local server
// Serves the app, stores its data in data/state.json, and sends browser push notifications on the reminder schedule.
// AI work happens in the user's own AI (ChatGPT, Gemini, Claude …): the page copies a question and reads the pasted answer.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const webpush = require('web-push');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
if (fs.existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));
const PORT = +process.env.PORT || 3000;
fs.mkdirSync(DATA, { recursive: true });

// ---------- shared reminder schedule ----------
const schedCtx = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', 'schedule.js'), 'utf8') + ';this.Sched=Sched;', schedCtx);
const Sched = schedCtx.Sched;

// ---------- storage ----------
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { const p = path.join(DATA, f); fs.writeFileSync(p + '.tmp', JSON.stringify(v)); fs.renameSync(p + '.tmp', p); };

let store = readJson('state.json', { rev: 0, state: null, actions: [] });
const saveStore = () => writeJson('state.json', store);

// Changes made from a notification (완료 / 1시간 뒤) are logged so a page that saves an older copy doesn't undo them.
function applyAction(state, a) {
  const t = state && state.tasks && state.tasks.find(x => x.id === a.id);
  if (!t) return;
  if (a.kind === 'done') { t.done = true; t.steps.forEach(s => { s.done = true; }); }
  if (a.kind === 'snooze') t.snooze = a.until;
}
function serverAction(id, kind, extra) {
  const a = Object.assign({ id, kind, rev: store.rev + 1 }, extra);
  applyAction(store.state, a);
  store.rev = a.rev;
  store.actions = store.actions.concat(a).slice(-50);
  saveStore();
}

// ---------- push ----------
let vapid = readJson('vapid.json', null);
if (!vapid) { vapid = webpush.generateVAPIDKeys(); writeJson('vapid.json', vapid); }
webpush.setVapidDetails('mailto:ai-secretary@localhost', vapid.publicKey, vapid.privateKey);
let subs = readJson('subscriptions.json', []);
let sent = readJson('sent.json', {});

async function push(payload) {
  const alive = [];
  for (const s of subs) {
    try { await webpush.sendNotification(s, JSON.stringify(payload)); alive.push(s); }
    catch (e) { if (e.statusCode !== 404 && e.statusCode !== 410) { alive.push(s); console.error('push failed', e.statusCode || e.message); } }
  }
  if (alive.length !== subs.length) { subs = alive; writeJson('subscriptions.json', subs); }
}

const fmtDue = t => { const [, m, d] = t.date.split('-').map(Number); return `${m}/${d}${t.time ? ' ' + t.time : ''}`; };
let lastTick = Date.now() - 60e3;
async function tick() {
  const now = Date.now(), from = lastTick;
  lastTick = now;
  const st = store.state;
  if (!st || !subs.length) return;
  let list = st.tasks.filter(t => !t.done && !t.mute).sort((a, b) => Sched.dueAt(a) - Sched.dueAt(b));
  if (st.settings && st.settings.gentle) list = list.slice(0, 1);
  for (const t of list) {
    const pts = Sched.schedule(t).map(p => ({ at: +p.at, l: p.l }));
    if (t.snooze) pts.push({ at: t.snooze, l: '1시간 뒤 다시' });
    const due = pts.filter(p => p.at > from && p.at <= now && !(t.snooze > now && p.at < t.snooze)).pop();
    const key = due && `${t.id}:${due.at}`;
    if (!due || sent[key]) continue;
    sent[key] = now;
    const step = t.steps.find(s => !s.done);
    await push({ id: t.id, title: t.title, body: `${due.l} · 마감 ${fmtDue(t)}${step && t.steps.length > 1 ? `\n다음 단계: ${step.t}` : ''}` });
  }
  for (const k in sent) if (now - sent[k] > 14 * 864e5) delete sent[k];
  writeJson('sent.json', sent);
}
setInterval(() => tick().catch(e => console.error('reminder tick failed', e)), 30e3);

// ---------- routes ----------
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(ROOT, 'public')));

app.get('/api/state', (req, res) => res.json({ rev: store.rev, state: store.state }));
app.put('/api/state', (req, res) => {
  const { state, baseRev } = req.body || {};
  if (!state || !Array.isArray(state.tasks)) return res.status(400).json({ error: 'bad state' });
  const missed = store.actions.filter(a => a.rev > (baseRev || 0));
  missed.forEach(a => applyAction(state, a));
  store.state = state;
  store.rev += 1;
  saveStore();
  res.json({ rev: store.rev, state: missed.length ? state : undefined });
});
app.post('/api/tasks/:id/:kind', (req, res) => {
  const { id, kind } = req.params;
  if (!['done', 'snooze'].includes(kind)) return res.status(404).end();
  serverAction(id, kind, kind === 'snooze' ? { until: Date.now() + 36e5 } : {});
  res.json({ ok: true, rev: store.rev });
});

app.get('/api/push/key', (req, res) => res.json({ key: vapid.publicKey }));
app.post('/api/push/subscribe', (req, res) => {
  const s = req.body;
  if (!s || !s.endpoint) return res.status(400).end();
  subs = subs.filter(x => x.endpoint !== s.endpoint).concat(s);
  writeJson('subscriptions.json', subs);
  res.json({ ok: true });
});
app.post('/api/push/test', async (req, res) => {
  if (!subs.length) return res.status(400).json({ error: '알림을 켠 브라우저가 없어요.' });
  await push({ title: '알림이 잘 와요', body: '마감이 다가오면 이렇게 알려드릴게요.' });
  res.json({ ok: true });
});

// start.bat sets OPEN_BROWSER so the page opens only once the server is ready
const url = `http://localhost:${PORT}`;
const openBrowser = () => { if (process.env.OPEN_BROWSER && process.platform === 'win32') require('node:child_process').exec(`start "" "${url}"`); };
const server = app.listen(PORT, err => {
  if (err) return; // Express 5 also calls this on errors; handled below
  console.log(`승인형 AI 비서: ${url}`);
  console.log('앱을 쓰는 동안 이 창은 닫지 마세요. 닫으면 앱과 알림이 멈춰요. (최소화는 괜찮아요)');
  openBrowser();
});
server.on('error', e => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`이미 켜져 있어요. 브라우저에서 ${url} 을 열어 주세요.`);
  openBrowser();
  setTimeout(() => process.exit(0), 1000);
});
