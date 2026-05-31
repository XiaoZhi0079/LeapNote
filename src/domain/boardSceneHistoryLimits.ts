export const MAX_BOARD_SCENE_HISTORY_ITEMS = 80;
export const MAX_BOARD_SCENE_HISTORY_BYTES = 2 * 1024 * 1024;

const serializedByteLength = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

export const limitHistoryItemsByBudget = <T>(
  history: T[],
  options: { maxItems?: number; maxBytes?: number } = {}
): T[] => {
  const maxItems = Math.max(0, Math.floor(options.maxItems ?? MAX_BOARD_SCENE_HISTORY_ITEMS));
  const maxBytes = Math.max(0, Math.floor(options.maxBytes ?? MAX_BOARD_SCENE_HISTORY_BYTES));
  if (maxItems === 0 || maxBytes === 0) return [];
  let limited = history.slice(-maxItems);

  while (limited.length > 0 && serializedByteLength(limited) > maxBytes) {
    limited = limited.slice(1);
  }

  return limited;
};
