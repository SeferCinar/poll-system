const WORKER_URL = 'https://pollsystem-api.sefercinar18.workers.dev';

const API = import.meta.env.PROD
  ? `${WORKER_URL}/api`
  : '/api';

function getToken() {
  return localStorage.getItem('token');
}

function buildWsUrl(roomCode) {
  const token = getToken();
  if (import.meta.env.PROD) {
    return `wss://pollsystem-api.sefercinar18.workers.dev/ws/${roomCode}?token=${token}`;
  }
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws/${roomCode}?token=${token}`;
}

export { buildWsUrl };

async function request(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const res = await fetch(`${API}${path}`, { ...options, headers });

  if (res.status === 401 && token) {
    localStorage.removeItem('token');
    window.location.href = '/login';
    return null;
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }

  return res.json();
}

export const api = {
  register: (data) => request('/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  login: (data) => request('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  me: () => request('/auth/me'),
  createPoll: (data) => request('/polls', { method: 'POST', body: JSON.stringify(data) }),
  getPolls: () => request('/polls'),
  getPoll: (id) => request(`/polls/${id}`),
  deletePoll: (id) => request(`/polls/${id}`, { method: 'DELETE' }),
  resetPoll: (id) => request(`/polls/${id}/reset`, { method: 'POST' }),
  getRoom: (code) => request(`/room/${code}`),
  getProfile: () => request('/profile'),
};
