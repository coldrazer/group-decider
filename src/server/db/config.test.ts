import { describe, expect, it } from 'vitest';

import { resolveDatabaseTarget } from './config';

describe('resolveDatabaseTarget', () => {
  it('routes postgres:// and postgresql:// URLs to Postgres, hiding credentials in the label', () => {
    for (const url of [
      'postgres://gd:secret@db.internal:6543/group_decider',
      'postgresql://gd:secret@db.internal:6543/group_decider',
    ]) {
      const target = resolveDatabaseTarget(url);
      expect(target).toEqual({
        kind: 'postgres',
        url,
        label: 'postgres://db.internal:6543/group_decider',
      });
    }
    expect(resolveDatabaseTarget('postgres://localhost/app').label).toBe(
      'postgres://localhost:5432/app',
    );
  });

  it('resolves file: URLs and bare paths to an embedded data directory', () => {
    expect(resolveDatabaseTarget('file:./data/pglite', '/srv/app')).toEqual({
      kind: 'embedded',
      dataDir: '/srv/app/data/pglite',
      label: 'embedded (data/pglite)',
    });
    expect(resolveDatabaseTarget('file:///var/lib/gd', '/srv/app').kind).toBe('embedded');
    expect(resolveDatabaseTarget('/app/data/app.db', '/app')).toMatchObject({
      kind: 'embedded',
      dataDir: '/app/data/app.db',
    });
  });

  it('resolves memory: to an in-memory embedded database', () => {
    expect(resolveDatabaseTarget('memory:')).toEqual({
      kind: 'embedded',
      dataDir: null,
      label: 'embedded (in-memory)',
    });
  });

  it('rejects what it cannot serve', () => {
    expect(() => resolveDatabaseTarget('')).toThrow('is empty');
    expect(() => resolveDatabaseTarget('mysql://localhost/app')).toThrow(/unsupported scheme/);
    expect(() => resolveDatabaseTarget('postgres://')).toThrow();
    expect(() => resolveDatabaseTarget('postgres://localhost:5432/')).toThrow(/database name/);
  });
});
