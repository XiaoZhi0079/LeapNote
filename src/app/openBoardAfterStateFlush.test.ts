import { afterEach, describe, expect, test, vi } from 'vitest';
import { openBoardAfterStateFlush } from './openBoardAfterStateFlush';

describe('openBoardAfterStateFlush', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test('waits for state flushing to settle before opening the board', async () => {
    let finishFlush: (() => void) | undefined;
    const flushState = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishFlush = resolve;
        })
    );
    const openBoard = vi.fn(async () => undefined);

    const openOperation = openBoardAfterStateFlush('card_1', flushState, openBoard);

    expect(openBoard).not.toHaveBeenCalled();
    finishFlush?.();
    await openOperation;

    expect(flushState).toHaveBeenCalledTimes(1);
    expect(openBoard).toHaveBeenCalledWith('card_1');
  });

  test('does not open the board on a timer while state flushing is still pending', async () => {
    vi.useFakeTimers();
    const flushState = vi.fn(() => new Promise<void>(() => undefined));
    const openBoard = vi.fn(async () => undefined);

    void openBoardAfterStateFlush('card_1', flushState, openBoard);
    await vi.advanceTimersByTimeAsync(1000);

    expect(flushState).toHaveBeenCalledTimes(1);
    expect(openBoard).not.toHaveBeenCalled();
  });

  test('does not open the board when state flushing rejects', async () => {
    const flushState = vi.fn(async () => {
      throw new Error('save failed');
    });
    const openBoard = vi.fn(async () => undefined);

    await expect(openBoardAfterStateFlush('card_1', flushState, openBoard)).rejects.toThrow('save failed');

    expect(openBoard).not.toHaveBeenCalled();
  });
});
