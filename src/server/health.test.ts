import { afterEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/health/route';
import { closeDb } from '@/lib/db';

afterEach(async () => {
  vi.unstubAllEnvs();
  await closeDb();
});

describe('GET /api/health', () => {
  it('reports db "ok" when SELECT 1 succeeds', async () => {
    vi.stubEnv('DATABASE_URL', 'memory:');
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');

    const body = await response.json();
    expect(body).toMatchObject({
      status: 'ok',
      db: 'ok',
      version: expect.any(String),
      database: { target: 'embedded (in-memory)', latencyMs: expect.any(Number) },
    });
  });

  it('reports db "down" with a 503 when Postgres is unreachable, without leaking credentials', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://gd:hunter2@127.0.0.1:1/group_decider');
    const response = await GET();
    expect(response.status).toBe(503);

    const body = await response.json();
    expect(body).toMatchObject({
      status: 'degraded',
      db: 'down',
      database: {
        target: 'postgres://127.0.0.1:1/group_decider',
        error: "Can't reach database server at 127.0.0.1:1",
      },
    });
    expect(JSON.stringify(body)).not.toContain('hunter2');
  });

  it('reports db "down" with a 503 when the environment is misconfigured', async () => {
    vi.stubEnv('DATABASE_URL', '');
    const response = await GET();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.db).toBe('down');
    expect(body.database.error).toMatch(/misconfigured/);
  });
});
