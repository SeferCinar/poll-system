import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';

export default function Profile() {
  const { user, logout } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.getProfile()
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="wrap"><div className="muted">Yükleniyor…</div></div>;

  return (
    <div className="wrap">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
        <h1>Profil</h1>
        <div className="row">
          <Link to="/" style={{ textDecoration: 'none' }}><button>Ana sayfa</button></Link>
          <button onClick={logout}>Çıkış</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h2 style={{ marginTop: 0 }}>{user?.displayName || user?.username}</h2>
        <div className="muted">@{user?.username}</div>
        {data && (
          <div className="row" style={{ marginTop: 12, gap: 20 }}>
            <div><span style={{ fontWeight: 600 }}>{data.stats.totalCreated}</span> <span className="muted">anket oluşturdu</span></div>
            <div><span style={{ fontWeight: 600 }}>{data.stats.totalVotes}</span> <span className="muted">oy verdi</span></div>
          </div>
        )}
      </div>

      {data?.createdPolls.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3 style={{ marginTop: 0, marginBottom: 10 }}>Oluşturduğun Anketler</h3>
          {data.createdPolls.map((p) => (
            <div key={p.id} className="poll-card" style={{ marginBottom: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 500 }}>{p.question}</div>
                  <div className="muted">{p.options.length} seçenek · {new Date(p.createdAt).toLocaleDateString('tr')}</div>
                </div>
                <Link to={`/room/${p.roomCode}`} className="tag" style={{ textDecoration: 'none', borderColor: '#4f8cff', color: '#4f8cff' }}>Aç</Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {data?.votedPolls.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3 style={{ marginTop: 0, marginBottom: 10 }}>Katıldığın Anketler</h3>
          {data.votedPolls.map((v, i) => (
            <div key={i} className="poll-card" style={{ marginBottom: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 500 }}>{v.question}</div>
                  <div className="muted">
                    Oy: <span style={{ color: '#e8eaed' }}>{v.votedOptions.join(', ')}</span> · {new Date(v.votedAt).toLocaleDateString('tr')}
                  </div>
                </div>
                {v.roomCode && (
                  <Link to={`/room/${v.roomCode}`} className="tag" style={{ textDecoration: 'none' }}>Katıl</Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
