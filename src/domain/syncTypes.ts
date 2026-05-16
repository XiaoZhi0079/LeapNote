import type { NoteHelperState } from './types';

export type SyncPushRequest = {
  items: unknown[];
};

export type SyncPushResponse = {
  acceptedIds: string[];
};

export type SyncPullRequest = {
  cursor: string | null;
};

export type SyncPullResponse = {
  cursor: string;
  state: NoteHelperState;
};

export type DeviceBindResponse = {
  deviceId: string;
  syncSpaceId: string;
};
