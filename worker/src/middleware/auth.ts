import { Context, Next } from 'hono';

export interface AuthUser {
  userId: string;
  username: string;
}

export interface Env {
  DB: D1Database;
  POLL_ROOM: DurableObjectNamespace;
  JWT_SECRET: string;
}

declare module 'hono' {
  interface ContextVariableMap {
    user: AuthUser;
  }
}

export async function authMiddleware(c: Context<{ Bindings: Env }>, next: Next) {
  const header = c.req.header('Authorization');
  if (!header || !header.startsWith('Bearer ')) {
    return c.json({ error: 'Yetkisiz erişim' }, 401);
  }
  const token = header.slice(7);

  try {
    const row = await c.env.DB
      .prepare('SELECT user_id, username FROM auth_tokens t JOIN users u ON t.user_id = u.id WHERE t.token = ? AND t.expires_at > ?')
      .bind(token, Date.now())
      .first<{ user_id: string; username: string }>();

    if (!row) {
      return c.json({ error: 'Geçersiz veya süresi dolmuş oturum' }, 401);
    }

    c.set('user', { userId: row.user_id, username: row.username });
    await next();
  } catch (e) {
    return c.json({ error: 'Sunucu hatası' }, 500);
  }
}
