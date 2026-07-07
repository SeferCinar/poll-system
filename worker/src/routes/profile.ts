import { Hono } from 'hono';
import { authMiddleware, AuthUser, Env } from '../middleware/auth';

const profile = new Hono<{ Bindings: Env }>();

profile.use('*', authMiddleware);

profile.get('/', async (c) => {
  const user = c.get('user') as AuthUser;

  const createdRows = await c.env.DB
    .prepare('SELECT id, room_code, question, options, status, created_at FROM polls WHERE creator_id = ? ORDER BY created_at DESC LIMIT 50')
    .bind(user.userId)
    .all<{ id: string; room_code: string; question: string; options: string; status: string; created_at: number }>();

  const createdPolls = createdRows.results.map((r: any) => ({
    id: r.id,
    roomCode: r.room_code,
    question: r.question,
    options: JSON.parse(r.options),
    status: r.status,
    createdAt: r.created_at,
  }));

  const votedRows = await c.env.DB
    .prepare(`SELECT v.poll_id, v.option_indexes, v.voted_at, p.question, p.options, p.room_code, p.status
              FROM poll_votes v JOIN polls p ON v.poll_id = p.id
              WHERE v.user_id = ?
              ORDER BY v.voted_at DESC LIMIT 50`)
    .bind(user.userId)
    .all<{ poll_id: string; option_indexes: string; voted_at: number; question: string; options: string; room_code: string; status: string }>();

  const votedPolls = votedRows.results.map((r: any) => {
    const opts = JSON.parse(r.options) as string[];
    const votedIndexes = JSON.parse(r.option_indexes) as number[];
    return {
      pollId: r.poll_id,
      roomCode: r.room_code,
      question: r.question,
      votedOptions: votedIndexes.map((i: number) => opts[i]),
      status: r.status,
      votedAt: r.voted_at,
    };
  });

  const totalCreated = await c.env.DB
    .prepare('SELECT COUNT(*) as c FROM polls WHERE creator_id = ?')
    .bind(user.userId)
    .first<{ c: number }>();

  const totalVotes = await c.env.DB
    .prepare('SELECT COUNT(*) as c FROM poll_votes WHERE user_id = ?')
    .bind(user.userId)
    .first<{ c: number }>();

  return c.json({
    createdPolls,
    votedPolls,
    stats: {
      totalCreated: totalCreated?.c || 0,
      totalVotes: totalVotes?.c || 0,
    },
  });
});

export default profile;
