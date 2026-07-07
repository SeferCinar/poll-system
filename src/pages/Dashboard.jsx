import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';

export default function Dashboard() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [polls, setPolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const [anonymous, setAnonymous] = useState(true);
  const [hideResults, setHideResults] = useState(false);
  const [timerSec, setTimerSec] = useState(0);

  const fetchPolls = useCallback(async () => {
    try {
      const data = await api.getPolls();
      setPolls(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchPolls(); }, [fetchPolls]);

  const submitCreate = async () => {
    const opts = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || opts.length < 2) return;
    try {
      const poll = await api.createPoll({
        question: question.trim(),
        options: opts,
        multi,
        anonymous,
        hideResults,
        timerSec: Number(timerSec) || 0,
      });
      setQuestion('');
      setOptions(['', '']);
      setCreating(false);
      nav(`/room/${poll.roomCode}`);
    } catch (e) {
      alert(e.message);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('Bu anketi silmek istediğine emin misin?')) return;
    try {
      await api.deletePoll(id);
      setPolls((p) => p.filter((x) => x.id !== id));
    } catch (e) {
      alert(e.message);
    }
  };

  if (loading) return <div className="wrap"><div className="muted">Yükleniyor…</div></div>;

  return (
    <div className="wrap">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
        <h1>Poll</h1>
        <div className="row">
          <span className="tag">{user?.displayName || user?.username}</span>
          <Link to="/profile" className="tag" style={{ textDecoration: 'none' }}>Profil</Link>
          <button onClick={logout}>Çıkış</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ marginTop: 0 }}>Anketlerin</h2>
          <button className="primary" onClick={() => setCreating(!creating)}>
            {creating ? 'Vazgeç' : '+ Yeni Anket'}
          </button>
        </div>

        {creating && (
          <div style={{ marginTop: 12 }}>
            <div className="muted">Soru</div>
            <textarea rows={2} value={question} placeholder="Soru..."
              onChange={(e) => setQuestion(e.target.value)} />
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
                  onChange={(e) => setTimerSec(e.target.value)} style={{ width: 60 }} /> sn timer
              </label>
            </div>
            <button className="primary" onClick={submitCreate}>Oluştur ve Aç</button>
          </div>
        )}
      </div>

      {polls.length === 0 && (
        <div className="card">
          <p className="muted">Henüz bir anket oluşturmadın. Yeni anket oluştur butonuna tıkla.</p>
        </div>
      )}

      <div className="poll-list">
        {polls.map((p) => (
          <div className="card poll-card" key={p.id}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div className="poll-q">{p.question}</div>
                <div className="muted" style={{ marginTop: 4 }}>
                  {p.options.length} seçenek · {p.status === 'active' ? 'Aktif' : 'Kapalı'} · {new Date(p.createdAt).toLocaleDateString('tr')}
                </div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <Link to={`/room/${p.roomCode}`} className="tag" style={{ textDecoration: 'none', borderColor: '#4f8cff', color: '#4f8cff' }}>Katıl</Link>
                <button onClick={() => { navigator.clipboard.writeText(`${location.origin}/room/${p.roomCode}`); alert('Link kopyalandı!'); }} style={{ fontSize: 11, padding: '4px 8px' }}>Link kopyala</button>
                <button className="danger" onClick={() => handleDelete(p.id)} style={{ fontSize: 11, padding: '4px 8px' }}>Sil</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
