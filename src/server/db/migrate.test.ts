import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { migrate, readMigrations, type Migration } from './migrate';

describe('migration runner', () => {
  // One embedded Postgres for these tests, wiped between them: each instance is a few
  // hundred MB of WebAssembly memory.
  let pg: PGlite;
  beforeAll(async () => {
    pg = await PGlite.create();
  });
  beforeEach(() => pg.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'));
  afterAll(() => pg.close());

  it('applies prisma/migrations once and records them like Prisma does', async () => {
    const all = await readMigrations();
    const names = [
      '20261202000000_init',
      '20261202010000_ai_quotas',
      '20261202020000_dashboard',
      '20261202030000_hardening',
    ];
    expect(all.map((migration) => migration.name)).toEqual(names);

    expect(await migrate(pg, all)).toEqual(names);
    expect(await migrate(pg, all)).toEqual([]);

    const { rows } = await pg.query<{ migration_name: string; checksum: string }>(
      'SELECT migration_name, checksum FROM "_prisma_migrations"',
    );
    expect(rows).toEqual(
      all.map((migration) => ({ migration_name: migration.name, checksum: migration.checksum })),
    );
  });

  it('refuses to continue when an applied migration was edited', async () => {
    const [init] = (await readMigrations()) as [Migration];
    await migrate(pg, [init]);
    await expect(migrate(pg, [{ ...init, checksum: 'f'.repeat(64) }])).rejects.toThrow(
      /was edited after it was applied/,
    );
  });

  it('rolls a failed migration back completely', async () => {
    const broken: Migration = {
      name: '20990101000000_broken',
      sql: 'CREATE TABLE half_done (id int); SELECT * FROM missing_table;',
      checksum: '0'.repeat(64),
    };
    await expect(migrate(pg, [broken])).rejects.toThrow(/Migration 20990101000000_broken failed/);
    const { rows } = await pg.query(`SELECT to_regclass('half_done') AS t`);
    expect(rows).toEqual([{ t: null }]);
    const { rows: recorded } = await pg.query('SELECT * FROM "_prisma_migrations"');
    expect(recorded).toEqual([]);
  });
});
