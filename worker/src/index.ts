import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { Env } from './middleware/auth';
import authRoutes from './routes/auth';
import pollRoutes from './routes/polls';
import roomRoutes from './routes/room';
import profileRoutes from './routes/profile';

export { PollRoom } from './do/PollRoom';

const app = new Hono<{ Bindings: Env }>();

app.use('*', cors({
  origin: ['http://localhost:5173', 'http://localhost:3001', 'https://polls-frontend.pages.dev', 'https://poll.sefercinar.com'],
  allowHeaders: ['Content-Type', 'Authorization'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  credentials: true,
}));

app.route('/api/auth', authRoutes);
app.route('/api/polls', pollRoutes);
app.route('/api/room', roomRoutes);
app.route('/api/profile', profileRoutes);

app.get('/ws/:roomCode', async (c) => {
  const roomCode = c.req.param('roomCode');
  const token = c.req.query('token');

  if (!token) {
    return c.json({ error: 'Token gerekli' }, 401);
  }

  const authRow = await c.env.DB
    .prepare('SELECT user_id FROM auth_tokens WHERE token = ? AND expires_at > ?')
    .bind(token, Date.now())
    .first<{ user_id: string }>();

  if (!authRow) {
    return c.json({ error: 'Geçersiz oturum' }, 401);
  }

  const userId = authRow.user_id;

  const user = await c.env.DB
    .prepare('SELECT id, username, display_name FROM users WHERE id = ?')
    .bind(userId)
    .first<{ id: string; username: string; display_name: string }>();

  if (!user) {
    return c.json({ error: 'Kullanıcı bulunamadı' }, 404);
  }

  const pollRow = await c.env.DB
    .prepare('SELECT id, creator_id, room_code, question, options, mode_multi, mode_anonymous, mode_hide_results FROM polls WHERE room_code = ?')
    .bind(roomCode)
    .first<{
      id: string; creator_id: string; room_code: string; question: string;
      options: string; mode_multi: number; mode_anonymous: number; mode_hide_results: number;
    }>();

  if (!pollRow) {
    return c.json({ error: 'Oda bulunamadı' }, 404);
  }

  const isAdmin = pollRow.creator_id === userId;

  const userData = {
    userId: user.id,
    username: user.display_name || user.username,
    isAdmin,
  };

  const pollData = {
    id: pollRow.id,
    question: pollRow.question,
    options: JSON.parse(pollRow.options) as string[],
    mode: {
      multi: !!pollRow.mode_multi,
      anonymous: !!pollRow.mode_anonymous,
      hideResults: !!pollRow.mode_hide_results,
    },
    creatorId: pollRow.creator_id,
  };

  const doId = c.env.POLL_ROOM.idFromName(roomCode);
  const stub = c.env.POLL_ROOM.get(doId);

  const wsRequest = new Request(c.req.raw.url, {
    headers: {
      Upgrade: 'websocket',
      'X-User': JSON.stringify(userData),
      'X-Poll': JSON.stringify(pollData),
    },
  });

  return stub.fetch(wsRequest);
});

export default app;
