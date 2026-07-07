import { Hono } from 'hono';
import { z } from 'zod';
import { hashPassword, verifyPassword, generateId, generateRoomCode } from '../utils/crypto';
import { authMiddleware, AuthUser, Env } from '../middleware/auth';

const auth = new Hono<{ Bindings: Env }>();

const registerSchema = z.object({
  username: z.string().min(3).max(20).regex(/^[a-zA-Z0-9_]+$/),
  password: z.string().min(4).max(100),
  displayName: z.string().min(1).max(30).optional(),
});

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

auth.post('/register', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Geçersiz veri', details: parsed.error.flatten() }, 400);
  }

  const { username, password, displayName } = parsed.data;

  const existing = await c.env.DB
    .prepare('SELECT id FROM users WHERE username = ?')
    .bind(username)
    .first();

  if (existing) {
    return c.json({ error: 'Bu kullanıcı adı zaten alınmış' }, 409);
  }

  const id = generateId();
  const passwordHash = await hashPassword(password);
  const name = displayName || username;

  await c.env.DB
    .prepare('INSERT INTO users (id, username, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, username, passwordHash, name, Date.now())
    .run();

  const token = generateId();
  const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

  await c.env.DB
    .prepare('INSERT INTO auth_tokens (token, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(token, id, expiresAt)
    .run();

  return c.json({ token, user: { id, username, displayName: name } }, 201);
});

auth.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Geçersiz veri' }, 400);
  }

  const { username, password } = parsed.data;

  const user = await c.env.DB
    .prepare('SELECT id, username, password_hash, display_name FROM users WHERE username = ?')
    .bind(username)
    .first<{ id: string; username: string; password_hash: string; display_name: string }>();

  if (!user) {
    return c.json({ error: 'Kullanıcı adı veya şifre hatalı' }, 401);
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    return c.json({ error: 'Kullanıcı adı veya şifre hatalı' }, 401);
  }

  const token = generateId();
  const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

  await c.env.DB
    .prepare('INSERT INTO auth_tokens (token, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(token, user.id, expiresAt)
    .run();

  return c.json({ token, user: { id: user.id, username: user.username, displayName: user.display_name } });
});

auth.get('/me', authMiddleware, async (c) => {
  const user = c.get('user') as AuthUser;

  const row = await c.env.DB
    .prepare('SELECT display_name, created_at FROM users WHERE id = ?')
    .bind(user.userId)
    .first<{ display_name: string; created_at: number }>();

  return c.json({
    id: user.userId,
    username: user.username,
    displayName: row?.display_name || user.username,
    createdAt: row?.created_at || 0,
  });
});

auth.post('/logout', authMiddleware, async (c) => {
  const token = c.req.header('Authorization')!.slice(7);
  await c.env.DB
    .prepare('DELETE FROM auth_tokens WHERE token = ?')
    .bind(token)
    .run();

  return c.json({ ok: true });
});

export default auth;
