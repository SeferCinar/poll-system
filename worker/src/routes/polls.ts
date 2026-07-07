import { Hono } from 'hono';
import { z } from 'zod';
import { generateId, generateRoomCode } from '../utils/crypto';
import { authMiddleware, AuthUser, Env } from '../middleware/auth';

const polls = new Hono<{ Bindings: Env }>();

const createPollSchema = z.object({
  question: z.string().min(1).max(300),
  options: z.array(z.string().min(1).max(80)).min(2).max(10),
  multi: z.boolean().optional().default(false),
  anonymous: z.boolean().optional().default(true),
  hideResults: z.boolean().optional().default(false),
  timerSec: z.number().int().min(0).max(3600).optional().default(0),
});

polls.use('*', authMiddleware);

polls.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createPollSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Geçersiz veri', details: parsed.error.flatten() }, 400);
  }

  const user = c.get('user') as AuthUser;
  const { question, options, multi, anonymous, hideResults, timerSec } = parsed.data;

  const id = generateId();
  const roomCode = generateRoomCode();
  const now = Date.now();

  await c.env.DB
    .prepare(`INSERT INTO polls (id, creator_id, room_code, question, options, mode_multi, mode_anonymous, mode_hide_results, status, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
    .bind(id, user.userId, roomCode, question, JSON.stringify(options), multi ? 1 : 0, anonymous ? 1 : 0, hideResults ? 1 : 0, now)
    .run();

  const result = {
    id,
    roomCode,
    question,
    options,
    mode: { multi, anonymous, hideResults },
    timerSec,
    createdAt: now,
  };

  return c.json(result, 201);
});

polls.get('/', async (c) => {
  const user = c.get('user') as AuthUser;

  const rows = await c.env.DB
    .prepare('SELECT id, room_code, question, options, mode_multi, mode_anonymous, mode_hide_results, status, created_at FROM polls WHERE creator_id = ? ORDER BY created_at DESC LIMIT 50')
    .bind(user.userId)
    .all<{
      id: string; room_code: string; question: string; options: string;
      mode_multi: number; mode_anonymous: number; mode_hide_results: number;
      status: string; created_at: number;
    }>();

  const items = rows.results.map((r: any) => ({
    id: r.id,
    roomCode: r.room_code,
    question: r.question,
    options: JSON.parse(r.options),
    mode: { multi: !!r.mode_multi, anonymous: !!r.mode_anonymous, hideResults: !!r.mode_hide_results },
    status: r.status,
    createdAt: r.created_at,
  }));

  return c.json(items);
});

polls.get('/:id', async (c) => {
  const id = c.req.param('id');
  const user = c.get('user') as AuthUser;

  const poll = await c.env.DB
    .prepare('SELECT * FROM polls WHERE id = ?')
    .bind(id)
    .first<{
      id: string; creator_id: string; room_code: string; question: string; options: string;
      mode_multi: number; mode_anonymous: number; mode_hide_results: number;
      status: string; revealed: number; locked: number; timer_end: number | null; created_at: number;
    }>();

  if (!poll) {
    return c.json({ error: 'Anket bulunamadı' }, 404);
  }

  const voteRow = await c.env.DB
    .prepare('SELECT option_indexes FROM poll_votes WHERE poll_id = ? AND user_id = ?')
    .bind(id, user.userId)
    .first<{ option_indexes: string }>();

  const myVote = voteRow ? JSON.parse(voteRow.option_indexes) : null;

  const votes = await c.env.DB
    .prepare('SELECT option_indexes FROM poll_votes WHERE poll_id = ?')
    .bind(id)
    .all<{ option_indexes: string }>();

  const options = JSON.parse(poll.options) as string[];
  const counts = options.map(() => 0);
  for (const v of votes.results) {
    const idxs = JSON.parse(v.option_indexes) as number[];
    for (const i of idxs) {
      if (counts[i] !== undefined) counts[i]++;
    }
  }

  const isOwner = poll.creator_id === user.userId;
  const showResults = poll.revealed || poll.locked || isOwner || (myVote !== null);

  return c.json({
    id: poll.id,
    roomCode: poll.room_code,
    question: poll.question,
    options,
    mode: { multi: !!poll.mode_multi, anonymous: !!poll.mode_anonymous, hideResults: !!poll.mode_hide_results },
    status: poll.status,
    revealed: !!poll.revealed,
    locked: !!poll.locked,
    timerEnd: poll.timer_end,
    createdAt: poll.created_at,
    myVote,
    counts: showResults ? counts : null,
    totalVotes: votes.results.length,
    isOwner,
  });
});

polls.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const user = c.get('user') as AuthUser;

  const poll = await c.env.DB
    .prepare('SELECT creator_id FROM polls WHERE id = ?')
    .bind(id)
    .first<{ creator_id: string }>();

  if (!poll) {
    return c.json({ error: 'Anket bulunamadı' }, 404);
  }
  if (poll.creator_id !== user.userId) {
    return c.json({ error: 'Sadece anket sahibi silebilir' }, 403);
  }

  await c.env.DB.prepare('DELETE FROM poll_votes WHERE poll_id = ?').bind(id).run();
  await c.env.DB.prepare('DELETE FROM polls WHERE id = ?').bind(id).run();

  return c.json({ ok: true });
});

polls.post('/:id/reset', async (c) => {
  const id = c.req.param('id');
  const user = c.get('user') as AuthUser;

  const poll = await c.env.DB
    .prepare('SELECT creator_id FROM polls WHERE id = ?')
    .bind(id)
    .first<{ creator_id: string }>();

  if (!poll) return c.json({ error: 'Anket bulunamadı' }, 404);
  if (poll.creator_id !== user.userId) return c.json({ error: 'Sadece anket sahibi sıfırlayabilir' }, 403);

  await c.env.DB.prepare('DELETE FROM poll_votes WHERE poll_id = ?').bind(id).run();
  await c.env.DB.prepare('UPDATE polls SET revealed = ?, locked = ?, timer_end = NULL WHERE id = ?')
    .bind(0, 0, id).run();

  return c.json({ ok: true });
});

export default polls;
