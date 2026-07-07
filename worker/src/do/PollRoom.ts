import { DurableObject } from 'cloudflare:workers';

interface Session {
  userId: string;
  username: string;
  isAdmin: boolean;
  webSocket: WebSocket;
  lastVoteAt: number;
  lastReactAt: number;
}

interface PollData {
  id: string;
  question: string;
  options: string[];
  mode: { multi: boolean; anonymous: boolean; hideResults: boolean };
  creatorId: string;
}

export class PollRoom extends DurableObject {
  private sessions: Map<WebSocket, Session> = new Map();
  private poll: PollData | null = null;
  private votes: Record<string, number[]> = {};
  private locked = false;
  private revealed = true;
  private timerEnd: number | null = null;
  private timerHandle: ReturnType<typeof setTimeout> | null = null;
  private storageVotes: Record<string, number[]> = {};

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      this.ctx.acceptWebSocket(server);

      const userHeader = request.headers.get('X-User') || '{}';
      const pollHeader = request.headers.get('X-Poll') || '{}';

      let userData: { userId: string; username: string; isAdmin: boolean } | null = null;
      let pollData: PollData | null = null;

      try { userData = JSON.parse(userHeader); } catch {}
      try { pollData = JSON.parse(pollHeader); } catch {}

      // Store metadata in serializedAttachment for use in webSocketMessage
      server.serializeAttachment(JSON.stringify({ user: userData, poll: pollData, state: 'connected' }));

      return new Response(null, { status: 101, webSocket: client });
    }

    // Used to set initial poll state from HTTP layer
    if (request.method === 'POST') {
      const body: any = await request.json().catch(() => ({}));
      if (body.poll) {
        this.poll = body.poll;
        this.locked = false;
        if (this.poll) {
          this.revealed = !this.poll.mode.hideResults;
        }
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response('PollRoom DO', { status: 200 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;

    let msg: any;
    try { msg = JSON.parse(message); } catch { return; }

    const session = this.sessions.get(ws);

    if (!session && msg.type === 'hello') {
      await this.handleHello(ws);
      return;
    }

    if (!session) {
      ws.close(4000, 'Not authenticated');
      return;
    }

    const now = Date.now();

    switch (msg.type) {
      case 'vote':
        if (this.locked) return;
        if (now - session.lastVoteAt < 80) return;
        session.lastVoteAt = now;

        const idx = Number(msg.index);
        if (!Number.isInteger(idx) || idx < 0 || idx >= (this.poll?.options.length || 0)) return;
        if (!this.poll) return;

        const uid = session.userId;
        if (this.poll.mode.multi) {
          const cur = this.votes[uid] || [];
          const set = new Set(cur);
          if (set.has(idx)) set.delete(idx); else set.add(idx);
          if (set.size === 0) {
            delete this.votes[uid];
          } else {
            this.votes[uid] = [...set].sort((a, b) => a - b);
          }
        } else {
          this.votes[uid] = [idx];
        }

        await this.persistVotes();
        this.broadcastState();
        break;

      case 'unvote':
        if (this.locked) return;
        if (!this.poll) return;
        delete this.votes[session.userId];
        await this.persistVotes();
        this.broadcastState();
        break;

      case 'reaction':
        if (now - session.lastReactAt < 250) return;
        session.lastReactAt = now;
        const emoji = String(msg.emoji || '').slice(0, 8);
        if (!emoji) return;
        this.broadcast({ type: 'reaction', emoji, name: session.username });
        break;

      case 'setPoll':
        if (!session.isAdmin) return;
        this.handleSetPoll(msg);
        break;

      case 'reset':
        if (!session.isAdmin) return;
        this.votes = {};
        this.locked = false;
        if (this.poll) this.revealed = !this.poll.mode.hideResults;
        this.clearTimer();
        await this.persistVotes();
        this.broadcastState();
        for (const [w, s] of this.sessions) this.sendMe(w, s);
        break;

      case 'reveal':
        if (!session.isAdmin) return;
        this.revealed = true;
        this.broadcastState();
        break;

      case 'lock':
        if (!session.isAdmin) return;
        this.locked = !!msg.locked;
        if (this.locked) this.clearTimer();
        this.broadcastState();
        break;

      case 'startTimer':
        if (!session.isAdmin) return;
        this.startTimer(Number(msg.seconds));
        this.broadcastState();
        break;

      case 'tieBreak':
        if (!session.isAdmin) return;
        this.handleTieBreak();
        break;
    }
  }

  async handleHello(ws: WebSocket) {
    let data: any;
    try { data = JSON.parse(ws.deserializeAttachment() || '{}'); } catch { return; }

    const user = data.user;
    const poll = data.poll;

    if (!user || !user.userId) {
      ws.close(4001, 'No user data');
      return;
    }

    // Set poll data if not already set
    if (!this.poll && poll) {
      this.poll = poll;
      this.revealed = !poll.mode?.hideResults;
    }

    // Restore votes from storage if needed
    if (Object.keys(this.votes).length === 0 && Object.keys(this.storageVotes).length > 0) {
      this.votes = { ...this.storageVotes };
    }

    const session: Session = {
      userId: user.userId,
      username: user.username,
      isAdmin: user.isAdmin,
      webSocket: ws,
      lastVoteAt: 0,
      lastReactAt: 0,
    };

    this.sessions.set(ws, session);
    this.sendMe(ws, session);
    this.sendState(ws);
    this.broadcastState();
  }

  webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean): void {
    this.sessions.delete(ws);
    this.broadcastState();
  }

  webSocketError(ws: WebSocket, error: unknown): void {
    this.sessions.delete(ws);
    this.broadcastState();
  }

  private sendState(ws: WebSocket) {
    const session = this.sessions.get(ws);
    if (!session || !this.poll) return;

    const voted = this.votes[session.userId] !== undefined;
    const showCounts = this.revealed || this.locked || session.isAdmin || voted;
    const showVoters = !this.poll.mode.anonymous && session.isAdmin;

    const voters: string[][] | null = showVoters
      ? this.poll.options.map((_, i) => {
          const names: string[] = [];
          for (const [uid, idxs] of Object.entries(this.votes)) {
            if (idxs.includes(i)) {
              const s = this.findSession(uid);
              names.push(s?.username || 'Anonim');
            }
          }
          return names;
        })
      : null;

    const counts = showCounts ? this.computeCounts() : null;

    ws.send(JSON.stringify({
      type: 'state',
      poll: {
        id: this.poll.id,
        question: this.poll.question,
        options: this.poll.options,
        counts,
        voters,
        total: Object.keys(this.votes).length,
        online: this.sessions.size,
        mode: this.poll.mode,
        revealed: this.revealed,
        locked: this.locked,
        timerEnd: this.timerEnd,
      },
    }));
  }

  private sendMe(ws: WebSocket, session: Session) {
    ws.send(JSON.stringify({
      type: 'me',
      vote: this.votes[session.userId] ?? null,
      isAdmin: session.isAdmin,
      name: session.username,
      userId: session.userId,
    }));
  }

  private broadcastState() {
    for (const [ws] of this.sessions) {
      this.sendState(ws);
    }
  }

  private broadcast(payload: object) {
    const msg = JSON.stringify(payload);
    for (const [ws] of this.sessions) {
      try { ws.send(msg); } catch {}
    }
  }

  private computeCounts(): number[] {
    if (!this.poll) return [];
    const c = this.poll.options.map(() => 0);
    for (const idxs of Object.values(this.votes)) {
      for (const i of idxs) {
        if (c[i] !== undefined) c[i]++;
      }
    }
    return c;
  }

  private findSession(userId: string): Session | undefined {
    for (const [, s] of this.sessions) {
      if (s.userId === userId) return s;
    }
    return undefined;
  }

  private handleSetPoll(msg: any) {
    const question = String(msg.question || '').slice(0, 300);
    const options: string[] = Array.isArray(msg.options)
      ? msg.options.map((o: any) => String(o).slice(0, 80)).filter(Boolean).slice(0, 10)
      : [];
    if (!question || options.length < 2) return;

    const mode = {
      multi: !!msg.mode?.multi,
      anonymous: msg.mode?.anonymous !== false,
      hideResults: !!msg.mode?.hideResults,
    };

    this.clearTimer();
    this.votes = {};
    this.poll = {
      id: this.poll?.id || '',
      question,
      options,
      mode,
      creatorId: this.poll?.creatorId || '',
    };
    this.locked = false;
    this.revealed = !mode.hideResults;

    if (Number(msg.timerSec) > 0) {
      this.startTimer(Number(msg.timerSec));
    }

    this.broadcastState();
    for (const [ws, s] of this.sessions) this.sendMe(ws, s);
  }

  private startTimer(seconds: number) {
    this.clearTimer();
    const sec = Math.min(3600, Math.max(1, Math.floor(seconds)));
    this.timerEnd = Date.now() + sec * 1000;
    this.locked = false;

    this.timerHandle = setTimeout(() => {
      this.locked = true;
      this.revealed = true;
      this.timerEnd = null;
      this.timerHandle = null;
      this.broadcastState();
    }, sec * 1000);
  }

  private clearTimer() {
    if (this.timerHandle) {
      clearTimeout(this.timerHandle);
      this.timerHandle = null;
    }
    this.timerEnd = null;
  }

  private handleTieBreak() {
    if (!this.poll) return;
    const counts = this.computeCounts();
    const max = Math.max(...counts, 0);
    if (max === 0) return;
    const tied = counts.map((n, i) => (n === max ? i : -1)).filter((i) => i >= 0);
    const winner = tied[Math.floor(Math.random() * tied.length)];
    this.broadcast({ type: 'tieBreak', winner, label: this.poll.options[winner], tied, options: this.poll.options });
  }

  private async persistVotes() {
    // Store votes in DO's transactional storage for persistence across hibernation
    this.storageVotes = { ...this.votes };
    await this.ctx.storage.put('votes', this.storageVotes);
  }
}
