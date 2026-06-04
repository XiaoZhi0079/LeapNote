import { createInitialState } from './defaults';
import type { LeapNoteRepository, OutboxItem } from './repository';
import type { LeapNoteState } from './types';

const stateKey = 'leapnote.state';
const revisionKey = 'leapnote.stateRevision';
const outboxKey = 'leapnote.outbox';
const cursorKey = 'leapnote.syncCursor';

export class BrowserLocalRepository implements LeapNoteRepository {
  private readonly storage: Storage;

  constructor(storage: Storage = window.localStorage) {
    this.storage = storage;
  }

  async loadState(): Promise<LeapNoteState> {
    const raw = this.storage.getItem(stateKey);
    if (!raw) return createInitialState();
    return JSON.parse(raw) as LeapNoteState;
  }

  async saveState(state: LeapNoteState): Promise<void> {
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
