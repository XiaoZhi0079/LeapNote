import type { LeapNoteState } from './types';

export type SaveStateScope = 'full' | 'console' | { kind: 'board' | 'detached-card'; cardId: string };
export type SaveStateOptions = {
  scope?: SaveStateScope;
};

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

export type LeapNoteRepository = {
  loadState(): Promise<LeapNoteState>;
  saveState(state: LeapNoteState, options?: SaveStateOptions): Promise<void>;
  getStateRevision(): Promise<string | null>;
  appendOutbox(item: OutboxItem): Promise<void>;
  listOutbox(): Promise<OutboxItem[]>;
  removeOutbox(ids: string[]): Promise<void>;
  getSyncCursor(): Promise<string | null>;
  setSyncCursor(cursor: string): Promise<void>;
};
