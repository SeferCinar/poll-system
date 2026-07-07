import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { api, buildWsUrl } from '../api/client';
import Wheel from './Wheel';

const REACTIONS = ['😂', '🔥', '👍', '👎', '🤔', '💯'];

function useTimer(timerEnd) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!timerEnd) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [timerEnd]);
  if (!timerEnd) return null;
  return Math.max(0, Math.ceil((timerEnd - now) / 1000));
}

export default function PollView({ roomCode }) {
  const [state, setState] = useState(null);
  const [me, setMe] = useState({ vote: null, isAdmin: false, name: '', userId: null });
  const [connected, setConnected] = useState(false);
  const [floats, setFloats] = useState([]);
  const [tieBreak, setTieBreak] = useState(null);
  const wsRef = useRef(null);
  const queueRef = useRef([]);

  useEffect(() => {
    let alive = true;
    let retry = 0;
    let ws;

    function connect() {
      ws = new WebSocket(buildWsUrl(roomCode));
      wsRef.current = ws;

      ws.onopen = () => {
        retry = 0;
        setConnected(true);
        const token = localStorage.getItem('token');
        ws.send(JSON.stringify({ type: 'hello', token, room: roomCode }));
        for (const m of queueRef.current) ws.send(JSON.stringify(m));
        queueRef.current = [];
      };

      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'state') setState(msg.poll);
        else if (msg.type === 'me') setMe({ vote: msg.vote, isAdmin: msg.isAdmin, name: msg.name, userId: msg.userId });
        else if (msg.type === 'reaction') {
          const id = Math.random().toString(36).slice(2);
          const x = 10 + Math.random() * 80;
          setFloats((f) => [...f, { id, emoji: msg.emoji, x, name: msg.name }]);
          setTimeout(() => setFloats((f) => f.filter((it) => it.id !== id)), 2200);
        } else if (msg.type === 'tieBreak') {
          setTieBreak({ winner: msg.winner, label: msg.label, options: state?.options || msg.options || [], tied: msg.tied });
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!alive) return;
        retry = Math.min(retry + 1, 6);
        setTimeout(connect, 500 * retry);
      };
      ws.onerror = () => ws?.close();
    }

    connect();
    return () => { alive = false; wsRef.current?.close(); };
  }, [roomCode]);

  const send = useCallback((msg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
    else queueRef.current.push(msg);
  }, []);

  // Keyboard 1-9
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.matches('input,textarea')) return;
      if (state?.locked) return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && state && n <= state.options.length) {
        send({ type: 'vote', index: n - 1 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, send]);

  const remaining = useTimer(state?.timerEnd);

  if (!state) {
    return <div className="card"><div className="muted">Bağlanıyor…</div></div>;
  }

  return (
    <>
      <div className="floats">
        {floats.map((f) => (
          <div key={f.id} className="float" style={{ left: `${f.x}%` }}>
            <span className="float-emoji">{f.emoji}</span>
            {f.name && <span className="float-name">{f.name}</span>}
          </div>
        ))}
      </div>

      {tieBreak && (
        <Wheel
          options={tieBreak.options}
          targetIndex={tieBreak.winner}
          resultLabel={tieBreak.label}
          onClose={() => setTieBreak(null)}
        />
      )}

      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
        <div />
        <div className="row">
          {!connected && <span className="tag" style={{ borderColor: '#a55' }}>bağlanıyor…</span>}
          <span className="tag">online: {state.online}</span>
          <span className="tag">oy: {state.total}</span>
          {state.locked && <span className="tag" style={{ borderColor: '#a55' }}>kilitli</span>}
          {me.isAdmin && <span className="tag" style={{ borderColor: '#4f8cff' }}>admin</span>}
        </div>
      </div>

      <Voter state={state} me={me} send={send} remaining={remaining} />
      <Reactions send={send} />
      {me.isAdmin && <AdminPanel state={state} send={send} />}
    </>
  );
}

function Voter({ state, me, send, remaining }) {
  const total = Math.max(1, state.total);
  const myVote = me.vote;
  const isSelected = (i) => Array.isArray(myVote) ? myVote.includes(i) : myVote === i;
  const counts = state.counts;
  const showResults = counts !== null;

  const prevCounts = useRef(counts);
  const [flash, setFlash] = useState({});
  useEffect(() => {
    if (!counts || !prevCounts.current) { prevCounts.current = counts; return; }
    const next = {};
    counts.forEach((c, i) => { if (prevCounts.current[i] !== c) next[i] = Date.now(); });
    if (Object.keys(next).length) {
      setFlash((f) => ({ ...f, ...next }));
      setTimeout(() => setFlash({}), 450);
    }
    prevCounts.current = counts;
  }, [counts]);

  const hasVoted = myVote !== null && myVote !== undefined && (!Array.isArray(myVote) || myVote.length > 0);

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="muted">
          Soru
          {state.mode?.multi && <span className="tag" style={{ marginLeft: 8 }}>çoklu seçim</span>}
          {state.mode?.hideResults && !state.revealed && <span className="tag" style={{ marginLeft: 8 }}>sonuçlar gizli</span>}
        </div>
        <div className="row">
          {remaining != null && <span className="tag" style={{ borderColor: remaining < 5 ? '#a55' : '#2a313d' }}>{remaining}s</span>}
          {hasVoted && !state.locked && (
            <button onClick={() => send({ type: 'unvote' })}>oyu geri al</button>
          )}
        </div>
      </div>
      <div className="question">{state.question}</div>

      <div className="options">
        {state.options.map((opt, i) => {
          const c = counts?.[i] ?? 0;
          const pct = showResults ? (c / total) * 100 : 0;
          const sel = isSelected(i);
          const flashing = !!flash[i];
          return (
            <button
              key={i}
              className={`opt ${sel ? 'selected' : ''} ${flashing ? 'flash' : ''}`}
              onClick={() => send({ type: 'vote', index: i })}
              disabled={state.locked}
            >
              <div className="bar" style={{ width: `${pct}%` }} />
              {showResults && <span className="count">{c}</span>}
              <span className="kbd">{i + 1}</span>
              <span className="label">{opt}</span>
              {state.voters && state.voters[i]?.length > 0 && (
                <div className="voters">
                  {state.voters[i].map((n, k) => <span key={k} className="chip">{n || 'Anonim'}</span>)}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {!showResults && (
        <div className="muted" style={{ marginTop: 10 }}>
          Sonuçlar oylama bitince / sen oy verince görünecek.
        </div>
      )}
    </div>
  );
}

function Reactions({ send }) {
  return (
    <div className="reactions">
      {REACTIONS.map((e) => (
        <button key={e} className="reaction" onClick={() => send({ type: 'reaction', emoji: e })}>{e}</button>
      ))}
    </div>
  );
}

function AdminPanel({ state, send }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const [anonymous, setAnonymous] = useState(true);
  const [hideResults, setHideResults] = useState(false);
  const [timerSec, setTimerSec] = useState(0);

  const submit = () => {
    const opts = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || opts.length < 2) return;
    send({
      type: 'setPoll',
      question: question.trim(),
      options: opts,
      mode: { multi, anonymous, hideResults },
      timerSec: Number(timerSec) || 0,
    });
    setQuestion('');
    setOptions(['', '']);
  };

  const presets = useMemo(() => ([
    { q: 'Devam edelim mi?', o: ['Evet', 'Hayır'] },
    { q: 'Hangisi?', o: ['A', 'B', 'C', 'D'] },
    { q: '1-5 puan', o: ['1', '2', '3', '4', '5'] },
  ]), []);

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h2 style={{ marginTop: 0 }}>Admin</h2>

      <div className="row" style={{ marginBottom: 8, gap: 6 }}>
        {presets.map((p, i) => (
          <button key={i} onClick={() => { setQuestion(p.q); setOptions(p.o); }}>{p.q}</button>
        ))}
      </div>

      <div className="muted">Soru</div>
      <textarea rows={2} value={question} placeholder="Soru..." onChange={(e) => setQuestion(e.target.value)} />
      <div className="muted" style={{ marginTop: 8 }}>Seçenekler</div>
      <div className="opts-edit">
        {options.map((o, i) => (
          <div className="row-edit" key={i}>
            <input type="text" value={o} placeholder={`seçenek ${i + 1}`}
              onChange={(e) => { const n = options.slice(); n[i] = e.target.value; setOptions(n); }} />
            <button onClick={() => setOptions(options.filter((_, j) => j !== i))} disabled={options.length <= 2}>−</button>
          </div>
        ))}
      </div>
      <div className="row" style={{ marginBottom: 8 }}>
        <button onClick={() => setOptions([...options, ''])} disabled={options.length >= 10}>+ seçenek</button>
      </div>

      <div className="row" style={{ gap: 14, flexWrap: 'wrap', marginBottom: 8 }}>
        <label className="check"><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> çoklu seçim</label>
        <label className="check"><input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} /> anonim</label>
        <label className="check"><input type="checkbox" checked={hideResults} onChange={(e) => setHideResults(e.target.checked)} /> sonuçları gizle</label>
        <label className="check">
          <input type="number" min="0" max="600" value={timerSec}
            onChange={(e) => setTimerSec(e.target.value)} style={{ width: 70 }} /> sn (0 = yok)
        </label>
      </div>

      <div className="row">
        <button className="primary" onClick={submit}>Yayınla</button>
      </div>

      <hr />
      <div className="muted" style={{ marginBottom: 6 }}>
        Aktif: <b>{state.question}</b> · {state.options.length} seçenek
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {state.mode?.hideResults && !state.revealed && (
          <button onClick={() => send({ type: 'reveal' })}>sonuçları aç</button>
        )}
        <button onClick={() => send({ type: 'lock', locked: !state.locked })}>
          {state.locked ? 'kilidi aç' : 'kilitle'}
        </button>
        <button onClick={() => { const s = prompt('Kaç saniye?', '30'); if (s) send({ type: 'startTimer', seconds: Number(s) }); }}>timer başlat</button>
        <button onClick={() => send({ type: 'tieBreak' })}>çark döndür</button>
        <button className="danger" onClick={() => send({ type: 'reset' })}>oyları sıfırla</button>
      </div>
    </div>
  );
}
