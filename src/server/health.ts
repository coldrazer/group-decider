import { APP_VERSION } from '@/lib/app';
import { getDbHandle, type DbHandle } from '@/lib/db';
import { EnvError } from '@/lib/env';

export type HealthReport = {
  status: 'ok' | 'degraded';
  db: 'ok' | 'down';
  version: string;
  time: string;
  uptimeSeconds: number;
  database: { target: string; latencyMs: number } | { target: string | null; error: string };
};

/** Runs SELECT 1 against the database and reports without ever throwing. */
export async function getHealthReport(
  getHandle: () => DbHandle = getDbHandle,
): Promise<HealthReport> {
  const base = {
    version: APP_VERSION,
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  };

  let target: string | null = null;
  try {
    const handle = getHandle();
    target = handle.target.label;
    const started = performance.now();
    await handle.db.$queryRaw`SELECT 1`;
    const latencyMs = Math.round((performance.now() - started) * 10) / 10;
    return { ...base, status: 'ok', db: 'ok', database: { target, latencyMs } };
  } catch (error) {
    return {
      ...base,
      status: 'degraded',
      db: 'down',
      database: { target, error: describeError(error) },
    };
  }
}

// One readable line. Prisma wraps the driver's reason ("Can't reach database server at
// …") after an "Invalid `prisma.$queryRaw()` invocation:" header, so prefer the last line.
// Driver errors can quote the connection string, so credentials are stripped.
function describeError(error: unknown): string {
  if (error instanceof EnvError) return `Environment misconfigured: ${error.problems.join(' ')}`;
  const message = error instanceof Error ? error.message : String(error);
  const lines = message
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const reason = lines.at(-1) ?? message;
  const driverMessage = /Message: `(.+)`$/.exec(reason)?.[1] ?? reason;
  return driverMessage.replace(/(postgres(?:ql)?:\/\/)[^@\s]*@/gi, '$1***@');
}
