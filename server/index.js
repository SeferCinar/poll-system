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

// Production: built React'i serve et
const distDir = path.join(__dirname, '..', 'dist');
app.use(express.static(distDir));
app.get('*', (req, res) => {
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) res.status(404).send('not built');
  });
});

// Tek bir aktif poll state
let poll = {
  id: randomUUID(),
  question: 'Soru bekleniyor...',
  options: ['Evet', 'Hayır'],
  votes: {}, // { clientId: optionIndex }
};

const clients = new Map(); // ws -> { id, name, isAdmin }

const ADMIN_KEY = 'admin'; // basit, kendi aranızda

function counts() {
  const c = poll.options.map(() => 0);
  for (const v of Object.values(poll.votes)) {
    if (typeof v === 'number' && c[v] !== undefined) c[v]++;
  }
  return c;
}

function publicState() {
  return {
    type: 'state',
    poll: {
      id: poll.id,
      question: poll.question,
      options: poll.options,
      counts: counts(),
      total: Object.keys(poll.votes).length,
      online: clients.size,
    },
  };
}

function broadcast(payload) {
  const msg = JSON.stringify(payload);
  for (const ws of clients.keys()) {
    if (ws.readyState === 1) ws.send(msg);
  }
}

function sendMyVote(ws) {
  const meta = clients.get(ws);
  if (!meta) return;
  ws.send(JSON.stringify({
    type: 'me',
    vote: poll.votes[meta.id] ?? null,
    isAdmin: meta.isAdmin,
    name: meta.name,
  }));
}

wss.on('connection', (ws) => {
  const meta = { id: randomUUID(), name: '', isAdmin: false };
  clients.set(ws, meta);

  ws.send(JSON.stringify(publicState()));
  sendMyVote(ws);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'hello') {
      meta.name = String(msg.name || '').slice(0, 20);
      if (msg.adminKey === ADMIN_KEY) meta.isAdmin = true;
      sendMyVote(ws);
      broadcast(publicState());
    }

    if (msg.type === 'vote') {
      const idx = Number(msg.index);
      if (Number.isInteger(idx) && idx >= 0 && idx < poll.options.length) {
        poll.votes[meta.id] = idx;
        broadcast(publicState());
        sendMyVote(ws);
      }
    }

    if (msg.type === 'unvote') {
      delete poll.votes[meta.id];
      broadcast(publicState());
      sendMyVote(ws);
    }

    if (msg.type === 'setPoll' && meta.isAdmin) {
      const question = String(msg.question || '').slice(0, 300);
      const options = Array.isArray(msg.options)
        ? msg.options.map((o) => String(o).slice(0, 80)).filter(Boolean).slice(0, 10)
        : [];
      if (!question || options.length < 2) return;
      poll = {
        id: randomUUID(),
        question,
        options,
        votes: {},
      };
      broadcast(publicState());
      for (const w of clients.keys()) sendMyVote(w);
    }

    if (msg.type === 'reset' && meta.isAdmin) {
      poll.votes = {};
      broadcast(publicState());
      for (const w of clients.keys()) sendMyVote(w);
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    broadcast(publicState());
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`[poll] server on :${PORT}`);
});
