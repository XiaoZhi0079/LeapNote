import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openBoard, openDetachedCard } from './windowBridge';

describe('windowBridge browser fallback', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('opens detached cards in a separate browser window when Tauri is unavailable', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    await openDetachedCard('card_1');

    expect(open).toHaveBeenCalledWith(
      '?window=detached-card&cardId=card_1',
      'detached-card-card_1',
      'width=292,height=54'
    );
  });

  test('opens boards in a separate browser window when Tauri is unavailable', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    await openBoard('card_1');

    expect(open).toHaveBeenCalledWith('?window=board&cardId=card_1', 'board-card_1', 'width=800,height=600');
  });
});
