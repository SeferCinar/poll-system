import React, { useEffect, useMemo, useRef, useState } from 'react';

function useWS() {
  const [state, setState] = useState(null);
  const [me, setMe] = useState({ vote: null, isAdmin: false, name: '' });
  const wsRef = useRef(null);
  const queueRef = useRef([]);

  useEffect(() => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    wsRef.current = ws;
    ws.onopen = () => {
      for (const m of queueRef.current) ws.send(JSON.stringify(m));
      queueRef.current = [];
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'state') setState(msg.poll);
      if (msg.type === 'me') setMe({ vote: msg.vote, isAdmin: msg.isAdmin, name: msg.name });
    };
    ws.onclose = () => {
      // basit reconnect
      setTimeout(() => location.reload(), 1500);
    };
    return () => ws.close();
  }, []);

  const send = (msg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
    else queueRef.current.push(msg);
  };

  return { state, me, send };
}

export default function App() {
  const { state, me, send } = useWS();
  const isAdmin = location.search.includes('admin');
  const [name, setName] = useState(localStorage.getItem('name') || '');
  const [helloSent, setHelloSent] = useState(false);

  useEffect(() => {
    if (!helloSent) {
      const adminKey = isAdmin ? 'admin' : '';
      send({ type: 'hello', name, adminKey });
      setHelloSent(true);
    }
  }, [helloSent, isAdmin, name, send]);

  if (!state) {
    return <div className="wrap"><div className="muted">Bağlanıyor…</div></div>;
  }

  return (
    <div className="wrap">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Poll</h1>
        <div className="row">
          <span className="tag">online: {state.online}</span>
          <span className="tag">oy: {state.total}</span>
          {me.isAdmin && <span className="tag" style={{ borderColor: '#4f8cff' }}>admin</span>}
        </div>
      </div>

      <Voter state={state} me={me} send={send} name={name} setName={setName} />

      {me.isAdmin && (
        <>
          <hr />
          <AdminPanel state={state} send={send} />
        </>
      )}
    </div>
  );
}

function Voter({ state, me, send, name, setName }) {
  const total = Math.max(1, state.total);
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="muted">Soru</div>
        {me.vote != null && (
          <button onClick={() => send({ type: 'unvote' })}>oyu geri al</button>
        )}
      </div>
      <div className="question">{state.question}</div>

      <div className="options">
        {state.options.map((opt, i) => {
          const c = state.counts[i] || 0;
          const pct = (c / total) * 100;
          const selected = me.vote === i;
          return (
            <button
              key={i}
              className={`opt ${selected ? 'selected' : ''}`}
              onClick={() => send({ type: 'vote', index: i })}
            >
              <div className="bar" style={{ width: `${pct}%` }} />
              <span className="count">{c}</span>
              <span className="label">{opt}</span>
            </button>
          );
        })}
      </div>

      <hr />
      <div className="row">
        <span className="muted" style={{ minWidth: 60 }}>İsim:</span>
        <input
          type="text"
          value={name}
          placeholder="opsiyonel"
          onChange={(e) => {
            setName(e.target.value);
            localStorage.setItem('name', e.target.value);
          }}
          style={{ maxWidth: 220 }}
        />
      </div>
    </div>
  );
}

function AdminPanel({ state, send }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const qRef = useRef(null);

  const submit = () => {
    const opts = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || opts.length < 2) return;
    send({ type: 'setPoll', question: question.trim(), options: opts });
    setQuestion('');
    setOptions(['', '']);
    qRef.current?.focus();
  };

  const onKey = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
  };

  const presets = useMemo(() => ([
    { q: 'Devam edelim mi?', o: ['Evet', 'Hayır'] },
    { q: 'Hangisi?', o: ['A', 'B', 'C', 'D'] },
    { q: '1-5 puan', o: ['1', '2', '3', '4', '5'] },
  ]), []);

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Admin</h2>

      <div className="row" style={{ marginBottom: 8 }}>
        {presets.map((p, i) => (
          <button key={i} onClick={() => { setQuestion(p.q); setOptions(p.o); }}>
            {p.q}
          </button>
        ))}
        <button onClick={() => send({ type: 'reset' })} className="danger">oyları sıfırla</button>
      </div>

      <div className="muted">Soru</div>
      <textarea
        ref={qRef}
        rows={2}
        value={question}
        placeholder="Soru..."
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={onKey}
      />

      <div className="muted" style={{ marginTop: 8 }}>Seçenekler</div>
      <div className="opts-edit">
        {options.map((o, i) => (
          <div className="row-edit" key={i}>
            <input
              type="text"
              value={o}
              placeholder={`seçenek ${i + 1}`}
              onChange={(e) => {
                const next = options.slice();
                next[i] = e.target.value;
                setOptions(next);
              }}
              onKeyDown={onKey}
            />
            <button onClick={() => setOptions(options.filter((_, j) => j !== i))} disabled={options.length <= 2}>−</button>
          </div>
        ))}
      </div>
      <div className="row">
        <button onClick={() => setOptions([...options, ''])} disabled={options.length >= 10}>+ seçenek</button>
        <button className="primary" onClick={submit}>Soruyu yayınla (Ctrl+Enter)</button>
      </div>

      <hr />
      <div className="muted">Aktif: <b>{state.question}</b> — {state.options.length} seçenek</div>
    </div>
  );
}
