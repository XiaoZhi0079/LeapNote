import { describe, expect, test, vi } from 'vitest';
import { createInitialState } from './defaults';
import { createCard } from './mutations';
import { TauriSqliteRepository, type SqlDatabase } from './tauriSqliteRepository';

const createMockDatabase = (): SqlDatabase & { rows: Record<string, string | null> } => {
  const rows: Record<string, string | null> = {};
  return {
    rows,
    async execute(sql, params) {
      if (sql.includes('INSERT INTO kv_store')) {
        rows[String(params?.[0])] = String(params?.[1] ?? '');
      }
      return { rowsAffected: 1 };
    },
    async select<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
      if (sql.includes('SELECT value FROM kv_store')) {
        const value = rows[String(params?.[0])];
        return (value == null ? [] : [{ value }]) as T[];
      }
      return [];
    }
  };
};

describe('TauriSqliteRepository', () => {
  test('loads empty state when sqlite has no saved state', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));

    await expect(repository.loadState()).resolves.toEqual(createInitialState());
  });

  test('saves and loads state through sqlite kv table', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));
    const state = createCard(createInitialState(), {
      id: 'card_1',
      title: '新的目标',
      goal: '从空白开始',
      now: '2026-05-13T00:00:00.000Z'
    });

    await repository.saveState(state);

    expect(db.rows['state']).toContain('新的目标');
    await expect(repository.loadState()).resolves.toEqual(state);
  });

  test('appends and removes outbox items', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));

    await repository.appendOutbox({
      id: 'outbox_1',
      entityType: 'card',
      entityId: 'card_1',
      operation: 'upsert',
      payload: { id: 'card_1' },
      createdAt: '2026-05-13T00:00:00.000Z'
    });

    expect(await repository.listOutbox()).toHaveLength(1);
    await repository.removeOutbox(['outbox_1']);
    expect(await repository.listOutbox()).toHaveLength(0);
  });

  test('creates sqlite database via plugin loader', async () => {
    const load = vi.fn().mockResolvedValue(createMockDatabase());

    await TauriSqliteRepository.create(load);

    expect(load).toHaveBeenCalledWith('sqlite:notehelper.db');
  });
});
