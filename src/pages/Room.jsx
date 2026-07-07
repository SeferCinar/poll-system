import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import PollView from '../components/PollView';

export default function Room() {
  const { code } = useParams();
  const { user } = useAuth();

  return (
    <div className="wrap">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <h1>Poll</h1>
        <div className="row">
          <span className="tag">oda: {code}</span>
          <span className="tag">{user?.displayName || user?.username}</span>
          <Link to="/" style={{ textDecoration: 'none' }}>
            <button>Ana sayfa</button>
          </Link>
        </div>
      </div>
      <PollView roomCode={code} />
    </div>
  );
}
