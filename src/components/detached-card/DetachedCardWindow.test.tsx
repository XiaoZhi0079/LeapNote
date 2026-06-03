import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NoteHelperStoreProvider } from '../../app/NoteHelperStore';
import type { NoteHelperState } from '../../domain/types';
import { DetachedCardWindow } from './DetachedCardWindow';

const mocks = vi.hoisted(() => ({
  closeCurrentWindow: vi.fn(),
  emitDetachedCardRecall: vi.fn(),
  emitDetachedCardDragMove: vi.fn(),
  emitDetachedCardDrop: vi.fn(),
  emitDetachedCardReady: vi.fn(),
  getCurrentWindowOuterPosition: vi.fn(),
  getCursorScreenPosition: vi.fn(),
  markCardRecalled: vi.fn(),
  moveCurrentWindowTo: vi.fn(),
  onDetachedCardDockConfirm: vi.fn(),
  onAppBeforeExit: vi.fn(),
  openBoard: vi.fn(),
  openConsole: vi.fn(),
  confirmCurrentWindowReadyForExit: vi.fn(),
  setAlwaysOnTop: vi.fn(),
  startDetachedCardNativeDrag: vi.fn()
}));

vi.mock('../../app/windowBridge', () => ({
  closeCurrentWindow: mocks.closeCurrentWindow,
  emitDetachedCardRecall: mocks.emitDetachedCardRecall,
  emitDetachedCardDragMove: mocks.emitDetachedCardDragMove,
  emitDetachedCardDrop: mocks.emitDetachedCardDrop,
  emitDetachedCardReady: mocks.emitDetachedCardReady,
  getCurrentWindowOuterPosition: mocks.getCurrentWindowOuterPosition,
  getCursorScreenPosition: mocks.getCursorScreenPosition,
  markCardRecalled: mocks.markCardRecalled,
  moveCurrentWindowTo: mocks.moveCurrentWindowTo,
  onDetachedCardDockConfirm: mocks.onDetachedCardDockConfirm,
  onAppBeforeExit: mocks.onAppBeforeExit,
  openBoard: mocks.openBoard,
  openConsole: mocks.openConsole,
  confirmCurrentWindowReadyForExit: mocks.confirmCurrentWindowReadyForExit,
  setAlwaysOnTop: mocks.setAlwaysOnTop,
  startDetachedCardNativeDrag: mocks.startDetachedCardNativeDrag
}));

const stateFixture = (): NoteHelperState => ({
  cards: [
    {
      id: 'card_1',
      title: '内部标题不显示',
      goal: '完成产品公测发布',
      status: 'active',
      colorStatus: 'active',
      placement: 'detached',
      sortOrder: 1000,
      currentNodeId: 'node_1',
      createdAt: '2026-05-15T00:00:00.000Z',
      updatedAt: '2026-05-15T00:00:00.000Z',
      sync: {
        deviceId: null,
        revision: 1,
        updatedAt: '2026-05-15T00:00:00.000Z',
        deletedAt: null
      }
    }
  ],
  nodes: [
    {
      id: 'node_1',
      cardId: 'card_1',
      text: '准备发布清单',
      x: 120,
      y: 120,
      colorStatus: 'active',
      createdAt: '2026-05-15T00:00:00.000Z',
      updatedAt: '2026-05-15T00:00:00.000Z',
      sync: {
        deviceId: null,
        revision: 1,
        updatedAt: '2026-05-15T00:00:00.000Z',
        deletedAt: null
      }
    }
  ],
  edges: []
});

const renderDetachedCard = async () => {
  localStorage.clear();
  localStorage.setItem('notehelper.state', JSON.stringify(stateFixture()));
  render(
    <NoteHelperStoreProvider>
      <DetachedCardWindow cardId="card_1" />
    </NoteHelperStoreProvider>
  );
  await screen.findByText('完成产品公测发布');
  return document.querySelector('.detached-card') as HTMLElement;
};

const dispatchPointerEvent = (target: Element, type: string, options: { button?: number; pointerId: number }) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'button', { value: options.button ?? 0 });
  Object.defineProperty(event, 'pointerId', { value: options.pointerId });
  fireEvent(target, event);
};

describe('DetachedCardWindow', () => {
  beforeEach(() => {
    mocks.onDetachedCardDockConfirm.mockResolvedValue(vi.fn());
    mocks.onAppBeforeExit.mockResolvedValue(vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.values(mocks).forEach((mock) => mock.mockReset());
  });

  test('renders a detached console card without a floating-window shell', async () => {
    await renderDetachedCard();

    expect(await screen.findByText('完成产品公测发布')).toBeInTheDocument();
    expect(screen.getByText('当前阶段：准备发布清单')).toBeInTheDocument();
    expect(screen.queryByText('内部标题不显示')).not.toBeInTheDocument();
    expect(document.querySelector('.window-titlebar')).not.toBeInTheDocument();
    expect(document.querySelector('.current-node-pill')).not.toBeInTheDocument();
    expect(document.querySelector('.card-meta-row')).not.toBeInTheDocument();
    expect(document.querySelector('.detached-card-stage')).toBeInTheDocument();
    expect(document.querySelector('.detached-card-stage .console-card.detached-card')).toBeInTheDocument();
    expect(document.querySelector('.detached-card-stage .console-card.detached-card')).toHaveClass('card-color-active');

    const detachedActions = document.querySelector('.console-card-actions') as HTMLElement;
    expect(within(detachedActions).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      '置顶',
      '选择卡片颜色',
      '打开画板',
      '收回'
    ]);
    expect(within(detachedActions).getByRole('button', { name: '置顶' })).toHaveClass('is-pinned');
    expect(document.querySelector('.pin-button')).not.toBeInTheDocument();
  });

  test('announces readiness after the detached card is rendered', async () => {
    await renderDetachedCard();

    await waitFor(() => expect(mocks.emitDetachedCardReady).toHaveBeenCalledWith({ cardId: 'card_1' }));
  });

  test('body drag moves the native window and emits drag and drop events', async () => {
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    mocks.getCursorScreenPosition
      .mockResolvedValueOnce({ x: 110, y: 210 })
      .mockResolvedValueOnce({ x: 140, y: 250 })
      .mockResolvedValueOnce({ x: 150, y: 260 });
    mocks.getCurrentWindowOuterPosition.mockResolvedValue({ x: 100, y: 200 });
    mocks.moveCurrentWindowTo.mockResolvedValue(true);
    const card = await renderDetachedCard();
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({ height: 54 } as DOMRect);

    dispatchPointerEvent(card, 'pointerdown', { button: 0, pointerId: 7 });
    await waitFor(() => expect(mocks.getCurrentWindowOuterPosition).toHaveBeenCalledTimes(1));
    dispatchPointerEvent(card, 'pointermove', { pointerId: 7 });
    await waitFor(() => expect(mocks.moveCurrentWindowTo).toHaveBeenCalledWith(130, 240));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(JSON.parse(localStorage.getItem('notehelper.state') ?? '{}').cards[0]).not.toHaveProperty(
      'detachedPosition'
    );
    dispatchPointerEvent(card, 'pointerup', { pointerId: 7 });

    expect(Element.prototype.setPointerCapture).toHaveBeenCalledWith(7);
    await waitFor(() =>
      expect(mocks.emitDetachedCardDragMove).toHaveBeenCalledWith({
        cardId: 'card_1',
        screenX: 140,
        screenY: 250,
        left: 130,
        top: 240,
        width: 292,
        height: 54
      })
    );
    await waitFor(() =>
      expect(mocks.emitDetachedCardDrop).toHaveBeenCalledWith({
        cardId: 'card_1',
        screenX: 150,
        screenY: 260,
        left: 140,
        top: 250,
        width: 292,
        height: 54
      })
    );
    expect(Element.prototype.releasePointerCapture).toHaveBeenCalledWith(7);
    await waitFor(() => {
      const savedState = JSON.parse(localStorage.getItem('notehelper.state') ?? '{}') as NoteHelperState;
      expect(savedState.cards[0]).toMatchObject({
        id: 'card_1',
        detachedPosition: { x: 140, y: 250 }
      });
    });
  });

  test('hands detached-card dragging to the native loop when available', async () => {
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    mocks.getCursorScreenPosition.mockResolvedValueOnce({ x: 110, y: 210 });
    mocks.getCurrentWindowOuterPosition.mockResolvedValue({ x: 100, y: 200 });
    mocks.startDetachedCardNativeDrag.mockResolvedValueOnce(true);
    const card = await renderDetachedCard();
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({ height: 54 } as DOMRect);

    dispatchPointerEvent(card, 'pointerdown', { button: 0, pointerId: 21 });
    await waitFor(() =>
      expect(mocks.startDetachedCardNativeDrag).toHaveBeenCalledWith({
        cardId: 'card_1',
        pointerOffsetX: 10,
        pointerOffsetY: 10,
        width: 292,
        height: 54,
        restoreAlwaysOnTop: true
      })
    );
    dispatchPointerEvent(card, 'pointermove', { pointerId: 21 });
    dispatchPointerEvent(card, 'pointerup', { pointerId: 21 });

    expect(mocks.moveCurrentWindowTo).not.toHaveBeenCalled();
    expect(mocks.emitDetachedCardDragMove).not.toHaveBeenCalled();
    expect(mocks.emitDetachedCardDrop).not.toHaveBeenCalled();
    expect(Element.prototype.releasePointerCapture).toHaveBeenCalledWith(21);
  });

  test('temporarily raises the detached card while dragging and restores the user pin state on drop', async () => {
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    mocks.getCursorScreenPosition
      .mockResolvedValueOnce({ x: 110, y: 210 })
      .mockResolvedValueOnce({ x: 150, y: 260 });
    mocks.getCurrentWindowOuterPosition.mockResolvedValue({ x: 100, y: 200 });
    const card = await renderDetachedCard();

    dispatchPointerEvent(card, 'pointerdown', { button: 0, pointerId: 17 });
    await waitFor(() => expect(mocks.setAlwaysOnTop).toHaveBeenCalledWith(true));

    dispatchPointerEvent(card, 'pointerup', { pointerId: 17 });

    await waitFor(() => expect(mocks.setAlwaysOnTop).toHaveBeenLastCalledWith(true));
  });

  test('restores an unpinned detached card after temporarily raising it during drag', async () => {
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    mocks.getCursorScreenPosition
      .mockResolvedValueOnce({ x: 110, y: 210 })
      .mockResolvedValueOnce({ x: 150, y: 260 });
    mocks.getCurrentWindowOuterPosition.mockResolvedValue({ x: 100, y: 200 });
    const card = await renderDetachedCard();

    fireEvent.click(screen.getByRole('button', { name: '置顶' }));
    await waitFor(() => expect(mocks.setAlwaysOnTop).toHaveBeenLastCalledWith(false));

    dispatchPointerEvent(card, 'pointerdown', { button: 0, pointerId: 18 });
    await waitFor(() => expect(mocks.setAlwaysOnTop).toHaveBeenLastCalledWith(true));
    dispatchPointerEvent(card, 'pointerup', { pointerId: 18 });

    await waitFor(() => expect(mocks.setAlwaysOnTop).toHaveBeenLastCalledWith(false));
  });

  test('action button pointerdown does not start dragging', async () => {
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    const card = await renderDetachedCard();

    dispatchPointerEvent(screen.getByRole('button', { name: '置顶' }), 'pointerdown', { button: 0, pointerId: 8 });
    dispatchPointerEvent(card, 'pointermove', { pointerId: 8 });

    expect(mocks.getCursorScreenPosition).not.toHaveBeenCalled();
    expect(mocks.getCurrentWindowOuterPosition).not.toHaveBeenCalled();
    expect(mocks.moveCurrentWindowTo).not.toHaveBeenCalled();
    expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled();
  });

  test('failed native move cancels drag without emitting move or drop', async () => {
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    mocks.getCursorScreenPosition
      .mockResolvedValueOnce({ x: 110, y: 210 })
      .mockResolvedValueOnce({ x: 140, y: 250 })
      .mockResolvedValueOnce({ x: 150, y: 260 });
    mocks.getCurrentWindowOuterPosition.mockResolvedValue({ x: 100, y: 200 });
    mocks.moveCurrentWindowTo.mockResolvedValue(false);
    const card = await renderDetachedCard();

    dispatchPointerEvent(card, 'pointerdown', { button: 0, pointerId: 9 });
    await waitFor(() => expect(mocks.getCurrentWindowOuterPosition).toHaveBeenCalledTimes(1));
    dispatchPointerEvent(card, 'pointermove', { pointerId: 9 });
    await waitFor(() => expect(mocks.moveCurrentWindowTo).toHaveBeenCalledWith(130, 240));
    dispatchPointerEvent(card, 'pointerup', { pointerId: 9 });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(Element.prototype.releasePointerCapture).toHaveBeenCalledWith(9);
    expect(mocks.emitDetachedCardDragMove).not.toHaveBeenCalled();
    expect(mocks.emitDetachedCardDrop).not.toHaveBeenCalled();
  });

  test('coalesces rapid native window moves while one move is in flight', async () => {
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    let finishFirstMove: (() => void) | undefined;
    mocks.getCursorScreenPosition
      .mockResolvedValueOnce({ x: 110, y: 210 })
      .mockResolvedValueOnce({ x: 140, y: 250 })
      .mockResolvedValueOnce({ x: 170, y: 280 });
    mocks.getCurrentWindowOuterPosition.mockResolvedValue({ x: 100, y: 200 });
    mocks.moveCurrentWindowTo.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          finishFirstMove = () => resolve(true);
        })
    );
    mocks.moveCurrentWindowTo.mockResolvedValue(true);
    const card = await renderDetachedCard();

    dispatchPointerEvent(card, 'pointerdown', { button: 0, pointerId: 11 });
    await waitFor(() => expect(mocks.getCurrentWindowOuterPosition).toHaveBeenCalledTimes(1));
    dispatchPointerEvent(card, 'pointermove', { pointerId: 11 });
    await waitFor(() => expect(mocks.moveCurrentWindowTo).toHaveBeenCalledTimes(1));
    dispatchPointerEvent(card, 'pointermove', { pointerId: 11 });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mocks.moveCurrentWindowTo).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishFirstMove?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(mocks.moveCurrentWindowTo).toHaveBeenCalledTimes(2));
    expect(mocks.moveCurrentWindowTo).toHaveBeenLastCalledWith(160, 270);
  });

  test('throttles native window moves to animation frames during rapid pointer moves', async () => {
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    mocks.getCursorScreenPosition
      .mockResolvedValueOnce({ x: 110, y: 210 })
      .mockResolvedValueOnce({ x: 150, y: 260 });
    mocks.getCurrentWindowOuterPosition.mockResolvedValue({ x: 100, y: 200 });
    mocks.moveCurrentWindowTo.mockResolvedValue(true);
    const card = await renderDetachedCard();

    dispatchPointerEvent(card, 'pointerdown', { button: 0, pointerId: 19 });
    await waitFor(() => expect(mocks.getCurrentWindowOuterPosition).toHaveBeenCalledTimes(1));

    dispatchPointerEvent(card, 'pointermove', { pointerId: 19 });
    dispatchPointerEvent(card, 'pointermove', { pointerId: 19 });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mocks.moveCurrentWindowTo).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.moveCurrentWindowTo).toHaveBeenCalledTimes(1));
  });

  test('dock confirm closes without flushing a stale detached snapshot', async () => {
    let dockConfirmHandler: ((payload: { cardId: string }) => void) | undefined;
    mocks.onDetachedCardDockConfirm.mockImplementation(async (handler) => {
      dockConfirmHandler = handler;
      return vi.fn();
    });
    await renderDetachedCard();
    await waitFor(() => expect(mocks.onDetachedCardDockConfirm).toHaveBeenCalled());

    dockConfirmHandler?.({ cardId: 'card_1' });

    expect(mocks.closeCurrentWindow).toHaveBeenCalledTimes(1);
  });

  test('recall waits for state flush before asking the console to dock the card', async () => {
    await renderDetachedCard();

    fireEvent.click(screen.getByRole('button', { name: '收回' }));

    expect(mocks.openConsole).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.emitDetachedCardRecall).toHaveBeenCalledWith({ cardId: 'card_1' }));
    expect(mocks.markCardRecalled).toHaveBeenCalledWith('card_1');
    expect(mocks.openConsole).toHaveBeenCalledTimes(1);
    expect(mocks.closeCurrentWindow).not.toHaveBeenCalled();
  });

  test('changes card color from the detached card window', async () => {
    const card = await renderDetachedCard();

    fireEvent.click(screen.getByRole('button', { name: '选择卡片颜色' }));
    fireEvent.click(screen.getByRole('button', { name: '卡片颜色：红色' }));

    await waitFor(() => {
      const savedState = JSON.parse(localStorage.getItem('notehelper.state') ?? '{}') as NoteHelperState;
      expect(savedState.cards[0]).toMatchObject({ id: 'card_1', colorStatus: 'blocked' });
    });
    expect(card).toHaveClass('card-color-blocked');
  });
});
