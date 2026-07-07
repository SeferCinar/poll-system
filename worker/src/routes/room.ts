import { Hono } from 'hono';
import { Env } from '../middleware/auth';

const room = new Hono<{ Bindings: Env }>();

room.get('/:code', async (c) => {
  const code = c.req.param('code');

  const poll = await c.env.DB
    .prepare('SELECT id, room_code, question, options, mode_multi, mode_anonymous, mode_hide_results, status, revealed, locked, timer_end, created_at FROM polls WHERE room_code = ?')
    .bind(code)
    .first<{
      id: string; room_code: string; question: string; options: string;
      mode_multi: number; mode_anonymous: number; mode_hide_results: number;
      status: string; revealed: number; locked: number; timer_end: number | null; created_at: number;
    }>();

  if (!poll) {
    return c.json({ error: 'Oda bulunamadı' }, 404);
  }

  const options = JSON.parse(poll.options) as string[];

  let counts: number[] | null = null;
  if (poll.revealed || poll.locked) {
    const votes = await c.env.DB
      .prepare('SELECT option_indexes FROM poll_votes WHERE poll_id = ?')
      .bind(poll.id)
      .all<{ option_indexes: string }>();

    counts = options.map(() => 0);
    for (const v of votes.results) {
      const idxs = JSON.parse(v.option_indexes) as number[];
      for (const i of idxs) {
        if (counts[i] !== undefined) counts[i]++;
      }
    }
  }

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
    counts,
  });
});

export default room;
