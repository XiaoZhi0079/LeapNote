import { beforeEach, describe, expect, test, vi } from 'vitest';

const eventMocks = vi.hoisted(() => ({
  emitTo: vi.fn(),
  listen: vi.fn()
}));

vi.mock('@tauri-apps/api/event', () => eventMocks);

import {
  closeDetachedCard,
  confirmCurrentWindowReadyForExit,
  emitDetachedCardDragMove,
  emitDetachedCardDockConfirm,
  emitDetachedCardDrop,
  emitDetachedCardReady,
  emitDetachedCardRecall,
  getCurrentWindowOuterPosition,
  getCursorScreenPosition,
  hideDetachedCard,
  moveCurrentWindowTo,
  onDetachedCardDockConfirm,
  onDetachedCardDragMove,
  onDetachedCardDrop,
  onDetachedCardReady,
  onDetachedCardRecall,
  onAppBeforeExit,
  openBoard,
  openDetachedCard,
  prepareDetachedCard,
  showDetachedCardAt,
  startDetachedCardNativeDrag,
  waitForDetachedCardReady
} from './windowBridge';

describe('windowBridge browser fallback', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    eventMocks.emitTo.mockReset();
    eventMocks.listen.mockReset();
    delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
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

  test('does not start native detached-card drag when Tauri is unavailable', async () => {
    await expect(
      startDetachedCardNativeDrag({
        cardId: 'card_1',
        pointerOffsetX: 10,
        pointerOffsetY: 12,
        width: 292,
        height: 54
      })
    ).resolves.toBe(false);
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

  test('does not emit detached card ready events when Tauri is unavailable', async () => {
    await expect(emitDetachedCardReady({ cardId: 'card_1' })).resolves.toBe(false);
  });

  test('treats detached cards as ready immediately when Tauri is unavailable', async () => {
    await expect(waitForDetachedCardReady('card_1')).resolves.toBe(true);
  });

  test('falls back to not ready when detached card readiness listener registration fails', async () => {
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    eventMocks.listen.mockRejectedValueOnce(new Error('listen failed'));

    await expect(waitForDetachedCardReady('card_1', 1)).resolves.toBe(false);
  });

  test('returns no-op detached card event unlisteners when Tauri is unavailable', async () => {
    const onDragMove = vi.fn();
    const onDrop = vi.fn();
    const onDockConfirm = vi.fn();
    const onRecall = vi.fn();
    const onReady = vi.fn();
    const onBeforeExit = vi.fn();

    const unlistenDragMove = await onDetachedCardDragMove(onDragMove);
    const unlistenDrop = await onDetachedCardDrop(onDrop);
    const unlistenDockConfirm = await onDetachedCardDockConfirm(onDockConfirm);
    const unlistenRecall = await onDetachedCardRecall(onRecall);
    const unlistenReady = await onDetachedCardReady(onReady);
    const unlistenBeforeExit = await onAppBeforeExit(onBeforeExit);

    expect(unlistenDragMove()).toBeUndefined();
    expect(unlistenDrop()).toBeUndefined();
    expect(unlistenDockConfirm()).toBeUndefined();
    expect(unlistenRecall()).toBeUndefined();
    expect(unlistenReady()).toBeUndefined();
    expect(unlistenBeforeExit()).toBeUndefined();
    expect(onDragMove).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
    expect(onDockConfirm).not.toHaveBeenCalled();
    expect(onRecall).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
    expect(onBeforeExit).not.toHaveBeenCalled();
  });
});
