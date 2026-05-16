import type { NoteHelperState } from './types';

export type OutboxOperation = 'upsert' | 'trash' | 'restore' | 'permanentDelete';
export type OutboxEntityType = 'card' | 'node' | 'edge';

export type OutboxItem = {
  id: string;
  entityType: OutboxEntityType;
  entityId: string;
  operation: OutboxOperation;
  payload: unknown;
  createdAt: string;
};

export type NoteHelperRepository = {
  loadState(): Promise<NoteHelperState>;
  saveState(state: NoteHelperState): Promise<void>;
  getStateRevision(): Promise<string | null>;
  appendOutbox(item: OutboxItem): Promise<void>;
  listOutbox(): Promise<OutboxItem[]>;
  removeOutbox(ids: string[]): Promise<void>;
  getSyncCursor(): Promise<string | null>;
  setSyncCursor(cursor: string): Promise<void>;
};
