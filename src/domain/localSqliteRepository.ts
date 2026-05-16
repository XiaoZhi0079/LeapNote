import { createInitialState } from './defaults';
import type { NoteHelperRepository, OutboxItem } from './repository';
import type { NoteHelperState } from './types';

const stateKey = 'notehelper.state';
const revisionKey = 'notehelper.stateRevision';
const outboxKey = 'notehelper.outbox';
const cursorKey = 'notehelper.syncCursor';

export class BrowserLocalRepository implements NoteHelperRepository {
  private readonly storage: Storage;

  constructor(storage: Storage = window.localStorage) {
    this.storage = storage;
  }

  async loadState(): Promise<NoteHelperState> {
    const raw = this.storage.getItem(stateKey);
    if (!raw) return createInitialState();
    return JSON.parse(raw) as NoteHelperState;
  }

  async saveState(state: NoteHelperState): Promise<void> {
    this.storage.setItem(stateKey, JSON.stringify(state));
    this.storage.setItem(revisionKey, new Date().toISOString());
  }

  async getStateRevision(): Promise<string | null> {
    return this.storage.getItem(revisionKey);
  }

  async appendOutbox(item: OutboxItem): Promise<void> {
    const items = await this.listOutbox();
    this.storage.setItem(outboxKey, JSON.stringify([...items, item]));
  }

  async listOutbox(): Promise<OutboxItem[]> {
    const raw = this.storage.getItem(outboxKey);
    return raw ? (JSON.parse(raw) as OutboxItem[]) : [];
  }

  async removeOutbox(ids: string[]): Promise<void> {
    const idSet = new Set(ids);
    const items = await this.listOutbox();
    this.storage.setItem(outboxKey, JSON.stringify(items.filter((item) => !idSet.has(item.id))));
  }

  async getSyncCursor(): Promise<string | null> {
    return this.storage.getItem(cursorKey);
  }

  async setSyncCursor(cursor: string): Promise<void> {
    this.storage.setItem(cursorKey, cursor);
  }
}
