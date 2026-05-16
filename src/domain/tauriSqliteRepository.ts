import { createInitialState } from './defaults';
import type { NoteHelperRepository, OutboxItem } from './repository';
import type { NoteHelperState } from './types';

export type SqlDatabase = {
  execute(sql: string, params?: unknown[]): Promise<unknown>;
  select<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
};

export type SqliteLoader = (url: string) => Promise<SqlDatabase>;

const dbUrl = 'sqlite:notehelper.db';
const stateKey = 'state';
const revisionKey = 'stateRevision';
const outboxKey = 'outbox';
const cursorKey = 'syncCursor';

export class TauriSqliteRepository implements NoteHelperRepository {
  constructor(private readonly databasePromise: Promise<SqlDatabase>) {}

  static async create(loader?: SqliteLoader): Promise<TauriSqliteRepository> {
    const loadDatabase = loader ?? (await import('@tauri-apps/plugin-sql')).default.load;
    return new TauriSqliteRepository(loadDatabase(dbUrl));
  }

  async loadState(): Promise<NoteHelperState> {
    await this.ensureSchema();
    const raw = await this.readValue(stateKey);
    return raw ? (JSON.parse(raw) as NoteHelperState) : createInitialState();
  }

  async saveState(state: NoteHelperState): Promise<void> {
    await this.writeValue(stateKey, JSON.stringify(state));
    await this.writeValue(revisionKey, new Date().toISOString());
  }

  async getStateRevision(): Promise<string | null> {
    await this.ensureSchema();
    return this.readValue(revisionKey);
  }

  async appendOutbox(item: OutboxItem): Promise<void> {
    const items = await this.listOutbox();
    await this.writeValue(outboxKey, JSON.stringify([...items, item]));
  }

  async listOutbox(): Promise<OutboxItem[]> {
    await this.ensureSchema();
    const raw = await this.readValue(outboxKey);
    return raw ? (JSON.parse(raw) as OutboxItem[]) : [];
  }

  async removeOutbox(ids: string[]): Promise<void> {
    const idSet = new Set(ids);
    const items = await this.listOutbox();
    await this.writeValue(outboxKey, JSON.stringify(items.filter((item) => !idSet.has(item.id))));
  }

  async getSyncCursor(): Promise<string | null> {
    await this.ensureSchema();
    return this.readValue(cursorKey);
  }

  async setSyncCursor(cursor: string): Promise<void> {
    await this.writeValue(cursorKey, cursor);
  }

  private async ensureSchema(): Promise<void> {
    const db = await this.databasePromise;
    await db.execute(
      'CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL)'
    );
  }

  private async readValue(key: string): Promise<string | null> {
    const db = await this.databasePromise;
    const rows = await db.select<{ value: string }>('SELECT value FROM kv_store WHERE key = ?', [key]);
    return rows[0]?.value ?? null;
  }

  private async writeValue(key: string, value: string): Promise<void> {
    await this.ensureSchema();
    const db = await this.databasePromise;
    await db.execute(
      'INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      [key, value, new Date().toISOString()]
    );
  }
}
