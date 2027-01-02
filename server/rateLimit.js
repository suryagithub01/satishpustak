import { getPgPool, ensurePgSchema } from './db.js';

const memoryBuckets = new Map();

function checkMemoryRateLimit({ key, now, windowMs, max }) {
  if (memoryBuckets.size > 5000) {
    for (const [k, stamps] of memoryBuckets.entries()) {
      const fresh = stamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) memoryBuckets.delete(k);
      else memoryBuckets.set(k, fresh);
    }
  }

  const recent = (memoryBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    const retrySec = Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000));
    return { allowed: false, retrySec };
  }
  recent.push(now);
  memoryBuckets.set(key, recent);
  return { allowed: true, retrySec: 0 };
}

/**
 * Create an Express rate-limiter middleware backed by PostgreSQL when
 * DATABASE_URL/POSTGRES_URL is configured (shared across serverless instances),
 * with automatic fallback to an in-memory sliding window.
 */
export function createRateLimiter({ windowMs, max, keyPrefix, keyFn }) {
  return async (req, res, next) => {
    const now = Date.now();
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const extra = keyFn ? String(keyFn(req) || '') : '';
    const key = `${keyPrefix}:${ip}${extra ? `:${extra}` : ''}`;

    const pool = getPgPool();
    if (pool) {
      try {
        await ensurePgSchema(pool);
        const result = await pool.query(
          `INSERT INTO spb_rate_limits (key, window_start, count)
           VALUES ($1, $2, 1)
           ON CONFLICT (key) DO UPDATE
           SET
             window_start = CASE
               WHEN ($2 - spb_rate_limits.window_start) >= $3 THEN $2
               ELSE spb_rate_limits.window_start
             END,
             count = CASE
               WHEN ($2 - spb_rate_limits.window_start) >= $3 THEN 1
               ELSE spb_rate_limits.count + 1
             END
           RETURNING window_start, count`,
          [key, now, windowMs]
        );
        const row = result.rows[0];
        if (row && Number(row.count) > max) {
          const elapsed = now - Number(row.window_start);
          const retrySec = Math.max(1, Math.ceil((windowMs - elapsed) / 1000));
          res.setHeader('Retry-After', String(retrySec));
          return res.status(429).json({
            error: `Too many requests. Please wait ${retrySec}s and try again.`,
          });
        }
        return next();
      } catch {
        // Fall back to in-memory limiter if Postgres is transiently unreachable
      }
    }

    const mem = checkMemoryRateLimit({ key, now, windowMs, max });
    if (!mem.allowed) {
      res.setHeader('Retry-After', String(mem.retrySec));
      return res.status(429).json({
        error: `Too many requests. Please wait ${mem.retrySec}s and try again.`,
      });
    }
    return next();
  };
}
