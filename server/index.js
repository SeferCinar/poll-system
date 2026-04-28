import express from 'express';
import { WebSocketServer } from 'ws';
import http from 'http';
import { randomUUID } from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const distDir = path.join(__dirname, '..', 'dist');
app.use(express.static(distDir));
app.get('*', (req, res) => {
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) res.status(404).send('not built');
  });
});

const ADMIN_KEY = 'admin';
const HISTORY_LIMIT = 20;

const clients = new Map(); // ws -> meta
const byId = new Map();    // clientId -> ws
const history = [];
let poll = newPoll('Soru bekleniyor...', ['Evet', 'Hayır']);
let timerHandle = null;

function newPoll(question, options, mode) {
  const m = {
    multi: !!mode?.multi,
    anonymous: mode?.anonymous !== false,
    hideResults: !!mode?.hideResults,
  };
  return {
    id: randomUUID(),
    question,
    options,
    votes: {},
    mode: m,
    revealed: !m.hideResults,
    locked: false,
    timerEnd: null,
    startedAt: Date.now(),
  };
}

function counts() {
  const c = poll.options.map(() => 0);
  for (const v of Object.values(poll.votes)) {
    const arr = Array.isArray(v) ? v : [v];
    for (const i of arr) if (c[i] !== undefined) c[i]++;
  }
  return c;
}

function voterLists() {
  const lists = poll.options.map(() => []);
  for (const [cid, v] of Object.entries(poll.votes)) {
    const ws = byId.get(cid);
    const meta = ws ? clients.get(ws) : null;
    const name = (meta && meta.name) || 'Anonim';
    const arr = Array.isArray(v) ? v : [v];
    for (const i of arr) if (lists[i]) lists[i].push(name);
  }
  return lists;
}

function snapshotFor(meta) {
  const voted = meta?.id != null && poll.votes[meta.id] !== undefined;
  const showCounts = poll.revealed || poll.locked || meta?.isAdmin || voted;
  const showVoters = !poll.mode.anonymous && !!meta?.isAdmin;
  return {
    id: poll.id,
    question: poll.question,
    options: poll.options,
    counts: showCounts ? counts() : null,
    voters: showVoters ? voterLists() : null,
    total: Object.keys(poll.votes).length,
    online: clients.size,
    mode: poll.mode,
    revealed: poll.revealed,
    locked: poll.locked,
    timerEnd: poll.timerEnd,
  };
}

function sendState(ws) {
  const meta = clients.get(ws);
  if (!meta || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'state', poll: snapshotFor(meta) }));
}

function sendMe(ws) {
  const meta = clients.get(ws);
  if (!meta || ws.readyState !== 1) return;
  ws.send(JSON.stringify({
    type: 'me',
    vote: meta.id ? poll.votes[meta.id] ?? null : null,
    isAdmin: meta.isAdmin,
    name: meta.name,
    clientId: meta.id,
  }));
}

function sendHistory(ws) {
  const meta = clients.get(ws);
  if (!meta?.isAdmin || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'history', items: history.slice().reverse() }));
}

function broadcastState() {
  for (const ws of clients.keys()) sendState(ws);
}

function broadcastRaw(payload) {
  const m = JSON.stringify(payload);
  for (const ws of clients.keys()) if (ws.readyState === 1) ws.send(m);
}

function archiveCurrent() {
  if (Object.keys(poll.votes).length === 0) return;
  history.push({
    question: poll.question,
    options: poll.options,
    counts: counts(),
    total: Object.keys(poll.votes).length,
    voters: !poll.mode.anonymous ? voterLists() : null,
    mode: poll.mode,
    finishedAt: Date.now(),
  });
  while (history.length > HISTORY_LIMIT) history.shift();
}

function clearTimer() {
  if (timerHandle) { clearTimeout(timerHandle); timerHandle = null; }
  poll.timerEnd = null;
}

function startTimer(seconds) {
  clearTimer();
  const sec = Math.min(3600, Math.max(1, Math.floor(seconds)));
  poll.timerEnd = Date.now() + sec * 1000;
  poll.locked = false;
  timerHandle = setTimeout(() => {
    poll.locked = true;
    poll.revealed = true;
    poll.timerEnd = null;
    timerHandle = null;
    broadcastState();
  }, sec * 1000);
}

wss.on('connection', (ws) => {
  const meta = { id: null, name: '', isAdmin: false, lastVoteAt: 0, lastReactAt: 0 };
  clients.set(ws, meta);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const now = Date.now();

    if (msg.type === 'hello') {
      const cid = typeof msg.clientId === 'string' && msg.clientId.length >= 8 ? msg.clientId : randomUUID();
      meta.id = cid;
      meta.name = String(msg.name || '').slice(0, 20);
      if (msg.adminKey === ADMIN_KEY) meta.isAdmin = true;
      byId.set(cid, ws);
      sendMe(ws);
      sendState(ws);
      if (meta.isAdmin) sendHistory(ws);
      broadcastState();
      return;
    }

    if (!meta.id) return;

    if (msg.type === 'vote') {
      if (poll.locked) return;
      if (now - meta.lastVoteAt < 80) return;
      meta.lastVoteAt = now;
      const idx = Number(msg.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= poll.options.length) return;
      if (poll.mode.multi) {
        const cur = Array.isArray(poll.votes[meta.id]) ? poll.votes[meta.id] : [];
        const set = new Set(cur);
        if (set.has(idx)) set.delete(idx); else set.add(idx);
        if (set.size === 0) delete poll.votes[meta.id];
        else poll.votes[meta.id] = [...set].sort((a, b) => a - b);
      } else {
        poll.votes[meta.id] = idx;
      }
      sendMe(ws);
      broadcastState();
      return;
    }

    if (msg.type === 'unvote') {
      if (poll.locked) return;
      delete poll.votes[meta.id];
      sendMe(ws);
      broadcastState();
      return;
    }

    if (msg.type === 'reaction') {
      if (now - meta.lastReactAt < 250) return;
      meta.lastReactAt = now;
      const emoji = String(msg.emoji || '').slice(0, 8);
      if (!emoji) return;
      broadcastRaw({ type: 'reaction', emoji, name: meta.name || '' });
      return;
    }

    if (msg.type === 'setName') {
      meta.name = String(msg.name || '').slice(0, 20);
      sendMe(ws);
      broadcastState();
      return;
    }

    if (!meta.isAdmin) return;

    if (msg.type === 'setPoll') {
      const question = String(msg.question || '').slice(0, 300);
      const options = Array.isArray(msg.options)
        ? msg.options.map((o) => String(o).slice(0, 80)).filter(Boolean).slice(0, 10)
        : [];
      if (!question || options.length < 2) return;
      archiveCurrent();
      clearTimer();
      poll = newPoll(question, options, msg.mode || {});
      if (Number.isFinite(msg.timerSec) && msg.timerSec > 0) startTimer(msg.timerSec);
      broadcastState();
      for (const w of clients.keys()) sendMe(w);
      for (const [w, m] of clients.entries()) if (m.isAdmin) sendHistory(w);
      return;
    }

    if (msg.type === 'reset') {
      poll.votes = {};
      poll.locked = false;
      poll.revealed = !poll.mode.hideResults;
      clearTimer();
      broadcastState();
      for (const w of clients.keys()) sendMe(w);
      return;
    }

    if (msg.type === 'reveal') {
      poll.revealed = true;
      broadcastState();
      return;
    }

    if (msg.type === 'lock') {
      poll.locked = !!msg.locked;
      if (poll.locked) clearTimer();
      broadcastState();
      return;
    }

    if (msg.type === 'startTimer') {
      const sec = Number(msg.seconds);
      if (Number.isFinite(sec) && sec > 0) {
        startTimer(sec);
        broadcastState();
      }
      return;
    }

    if (msg.type === 'tieBreak') {
      const c = counts();
      const max = Math.max(...c);
      if (max === 0) return;
      const tied = c.map((n, i) => (n === max ? i : -1)).filter((i) => i >= 0);
      const winner = tied[Math.floor(Math.random() * tied.length)];
      broadcastRaw({ type: 'tieBreak', winner, label: poll.options[winner], tied });
      return;
    }

    if (msg.type === 'replay') {
      const idx = Number(msg.index);
      const reversed = history.slice().reverse();
      const item = reversed[idx];
      if (!item) return;
      archiveCurrent();
      clearTimer();
      poll = newPoll(item.question, item.options, item.mode);
      broadcastState();
      for (const w of clients.keys()) sendMe(w);
      for (const [w, m] of clients.entries()) if (m.isAdmin) sendHistory(w);
      return;
    }
  });

  ws.on('close', () => {
    if (meta.id && byId.get(meta.id) === ws) byId.delete(meta.id);
    clients.delete(ws);
    broadcastState();
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`[poll] :${PORT}`));
