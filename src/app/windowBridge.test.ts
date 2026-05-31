import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  closeDetachedCard,
  confirmCurrentWindowReadyForExit,
  emitDetachedCardDragMove,
  emitDetachedCardDockConfirm,
  emitDetachedCardDrop,
  emitDetachedCardRecall,
  getCurrentWindowOuterPosition,
  getCursorScreenPosition,
  hideDetachedCard,
  moveCurrentWindowTo,
  onDetachedCardDockConfirm,
  onDetachedCardDragMove,
  onDetachedCardDrop,
  onDetachedCardRecall,
  onAppBeforeExit,
  openBoard,
  openDetachedCard,
  prepareDetachedCard,
  showDetachedCardAt
} from './windowBridge';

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

  test('does not move the current window when Tauri is unavailable', async () => {
    await expect(moveCurrentWindowTo(10, 20)).resolves.toBe(false);
  });

  test('does not close detached cards when Tauri is unavailable', async () => {
    await expect(closeDetachedCard('card_1')).resolves.toBe(false);
  });

  test('does not prepare detached cards when Tauri is unavailable', async () => {
    await expect(prepareDetachedCard('card_1', 10, 20)).resolves.toBe(false);
  });

  test('does not hide detached cards when Tauri is unavailable', async () => {
    await expect(hideDetachedCard('card_1')).resolves.toBe(false);
  });

  test('opens a detached card when showing at a position in browser fallback', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    await expect(showDetachedCardAt('card_1', 10, 20)).resolves.toBe(false);

    expect(open).toHaveBeenCalledWith(
      '?window=detached-card&cardId=card_1',
      'detached-card-card_1',
      'width=292,height=54'
    );
  });

  test('does not read screen positions when Tauri is unavailable', async () => {
    await expect(getCursorScreenPosition()).resolves.toBeNull();
    await expect(getCurrentWindowOuterPosition()).resolves.toBeNull();
  });

  test('does not confirm app exit readiness when Tauri is unavailable', async () => {
    await expect(confirmCurrentWindowReadyForExit()).resolves.toBe(false);
  });

  test('does not emit detached card drag move events when Tauri is unavailable', async () => {
    await expect(
      emitDetachedCardDragMove({ cardId: 'card_1', screenX: 10, screenY: 20, height: 54 })
    ).resolves.toBe(false);
  });

  test('does not emit detached card drop events when Tauri is unavailable', async () => {
    await expect(emitDetachedCardDrop({ cardId: 'card_1', screenX: 10, screenY: 20 })).resolves.toBe(false);
  });

  test('does not emit detached card dock confirm events when Tauri is unavailable', async () => {
    await expect(emitDetachedCardDockConfirm({ cardId: 'card_1' })).resolves.toBe(false);
  });

  test('does not emit detached card recall events when Tauri is unavailable', async () => {
    await expect(emitDetachedCardRecall({ cardId: 'card_1' })).resolves.toBe(false);
  });

  test('returns no-op detached card event unlisteners when Tauri is unavailable', async () => {
    const onDragMove = vi.fn();
    const onDrop = vi.fn();
    const onDockConfirm = vi.fn();
    const onRecall = vi.fn();
    const onBeforeExit = vi.fn();

    const unlistenDragMove = await onDetachedCardDragMove(onDragMove);
    const unlistenDrop = await onDetachedCardDrop(onDrop);
    const unlistenDockConfirm = await onDetachedCardDockConfirm(onDockConfirm);
    const unlistenRecall = await onDetachedCardRecall(onRecall);
    const unlistenBeforeExit = await onAppBeforeExit(onBeforeExit);

    expect(unlistenDragMove()).toBeUndefined();
    expect(unlistenDrop()).toBeUndefined();
    expect(unlistenDockConfirm()).toBeUndefined();
    expect(unlistenRecall()).toBeUndefined();
    expect(unlistenBeforeExit()).toBeUndefined();
    expect(onDragMove).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
    expect(onDockConfirm).not.toHaveBeenCalled();
    expect(onRecall).not.toHaveBeenCalled();
    expect(onBeforeExit).not.toHaveBeenCalled();
  });
});
