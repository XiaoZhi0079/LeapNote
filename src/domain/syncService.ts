import type { NoteHelperRepository } from './repository';
import type { CloudflareSyncClient } from './cloudflareSyncClient';

export const pushOutbox = async (
  repository: NoteHelperRepository,
  client: Pick<CloudflareSyncClient, 'push'>
): Promise<number> => {
  const items = await repository.listOutbox();
  if (items.length === 0) return 0;

  const response = await client.push({ items });
  await repository.removeOutbox(response.acceptedIds);
  return response.acceptedIds.length;
};

export const pullRemoteState = async (
  repository: NoteHelperRepository,
  client: Pick<CloudflareSyncClient, 'pull'>
): Promise<void> => {
  const cursor = await repository.getSyncCursor();
  const response = await client.pull(cursor);
  await repository.saveState(response.state);
  await repository.setSyncCursor(response.cursor);
};
