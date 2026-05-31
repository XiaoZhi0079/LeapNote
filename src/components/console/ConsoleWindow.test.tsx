import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { NoteHelperStoreProvider } from '../../app/NoteHelperStore';
import {
  closeDetachedCard,
  emitDetachedCardDockConfirm,
  getCurrentWindowOuterPosition,
  hideDetachedCard,
  moveDetachedCardTo,
  onDetachedCardRecall,
  openDetachedCardAt,
  prepareDetachedCard,
  showDetachedCardAt
} from '../../app/windowBridge';
import type { Card, CardPlacement, NoteHelperState } from '../../domain/types';
import { ConsoleWindow } from './ConsoleWindow';

vi.mock('../../app/windowBridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/windowBridge')>();
  return {
    ...actual,
    closeDetachedCard: vi.fn(actual.closeDetachedCard),
    emitDetachedCardDockConfirm: vi.fn(actual.emitDetachedCardDockConfirm),
    getCurrentWindowOuterPosition: vi.fn(actual.getCurrentWindowOuterPosition),
    hideDetachedCard: vi.fn(actual.hideDetachedCard),
    moveDetachedCardTo: vi.fn(actual.moveDetachedCardTo),
    onDetachedCardRecall: vi.fn(actual.onDetachedCardRecall),
    openDetachedCardAt: vi.fn(actual.openDetachedCardAt),
    prepareDetachedCard: vi.fn(actual.prepareDetachedCard),
    showDetachedCardAt: vi.fn(actual.showDetachedCardAt)
  };
});

const cardFixture = (id: string, goal: string, placement: CardPlacement, sortOrder: number): Card => ({
  id,
  title: goal,
  goal,
  status: 'active',
  colorStatus: 'active',
  placement,
  sortOrder,
  currentNodeId: null,
  createdAt: '2026-05-17T00:00:00.000Z',
  updatedAt: '2026-05-17T00:00:00.000Z',
  sync: {
    deviceId: null,
    revision: 1,
    updatedAt: '2026-05-17T00:00:00.000Z',
    deletedAt: null
  }
});

const renderConsoleWithState = async (state: NoteHelperState) => {
  localStorage.clear();
  localStorage.setItem('notehelper.state', JSON.stringify(state));
  render(
    <NoteHelperStoreProvider>
      <ConsoleWindow />
    </NoteHelperStoreProvider>
  );
  await waitFor(() => {
    state.cards
      .filter((card) => card.placement !== 'detached')
      .forEach((card) => expect(screen.getByText(card.goal)).toBeInTheDocument());
  });
};

const mockCardListGeometry = (list: Element, cardRects: Array<Pick<DOMRect, 'top' | 'bottom' | 'height'>>) => {
  vi.spyOn(list, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 100,
    top: 100,
    bottom: 320,
    left: 10,
    right: 310,
    width: 300,
    height: 220,
    toJSON: () => ({})
  } as DOMRect);

  Array.from(list.querySelectorAll('.console-card')).forEach((card, index) => {
    const rect = cardRects[index];
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
      x: 10,
      y: rect.top,
      top: rect.top,
      bottom: rect.bottom,
      left: 10,
      right: 310,
      width: 300,
      height: rect.height,
      toJSON: () => ({})
    } as DOMRect);
  });
};

const dispatchDetachedDragMove = async (payload: { cardId: string; screenX: number; screenY: number; height: number }) => {
  await act(async () => {
    window.dispatchEvent(new CustomEvent('notehelper:test-detached-card-drag-move', { detail: payload }));
    await Promise.resolve();
  });
};

const dispatchDetachedDrop = async (payload: {
  cardId: string;
  screenX: number;
  screenY: number;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
}) => {
  await act(async () => {
    window.dispatchEvent(new CustomEvent('notehelper:test-detached-card-drop', { detail: payload }));
    await Promise.resolve();
  });
};

const mockWindowScreenOrigin = (screenX: number, screenY: number) => {
  vi.spyOn(window, 'screenX', 'get').mockReturnValue(screenX);
  vi.spyOn(window, 'screenY', 'get').mockReturnValue(screenY);
};

const mockDevicePixelRatio = (devicePixelRatio: number) => {
  vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(devicePixelRatio);
};

describe('ConsoleWindow', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('renders the Yueqian brand in the console window title', async () => {
    await renderConsoleWithState({ cards: [], nodes: [], edges: [], boardScenes: [], stageBlocks: [] });

    expect(screen.getByRole('heading', { name: '跃签' })).toBeInTheDocument();
  });

  test('new card flow only asks for a goal instead of a card title', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));

    expect(screen.queryByLabelText('卡片标题')).not.toBeInTheDocument();
    expect(screen.getByLabelText('目标')).toHaveValue('');
    expect(screen.queryByText('产品上线准备')).not.toBeInTheDocument();
  });

  test('saves user-entered card content', async () => {
    localStorage.clear();
    vi.spyOn(window, 'open').mockReturnValue(null);
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '从空白开始');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(screen.getByText('从空白开始')).toBeInTheDocument();
    expect(screen.getByText('当前阶段：未设置当前阶段')).toBeInTheDocument();
  });

  test('flushes a newly created card before opening its board window', async () => {
    localStorage.clear();
    let persistedCardWasAvailableWhenOpening = false;
    const open = vi.spyOn(window, 'open').mockImplementation(() => {
      const persistedState = JSON.parse(localStorage.getItem('notehelper.state') ?? '{"cards":[]}') as NoteHelperState;
      persistedCardWasAvailableWhenOpening = persistedState.cards.some((card) => card.goal === '刚建即打开画板');
      return null;
    });
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '刚建即打开画板');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByText('刚建即打开画板')).toBeInTheDocument();
    localStorage.removeItem('notehelper.state');

    await userEvent.click(screen.getByRole('button', { name: '打开画板' }));

    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(persistedCardWasAvailableWhenOpening).toBe(true);
  });

  test('does not open the board when the pre-open state flush fails', async () => {
    localStorage.clear();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '保存失败也打开画板');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      const persistedState = JSON.parse(localStorage.getItem('notehelper.state') ?? '{"cards":[]}') as NoteHelperState;
      expect(persistedState.cards.some((card) => card.goal === '保存失败也打开画板')).toBe(true);
    });

    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(this: Storage, key: string, value: string) {
      if (key === 'notehelper.state') throw new Error('simulated save failure');
      return originalSetItem.call(this, key, value);
    });

    await userEvent.click(screen.getByRole('button', { name: '打开画板' }));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(open).not.toHaveBeenCalled();
  });

  test('drags a compact console card out of the slot area as the same card', async () => {
    localStorage.clear();
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(prepareDetachedCard).mockClear();
    vi.mocked(openDetachedCardAt).mockClear();
    vi.mocked(showDetachedCardAt).mockClear();
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '脱离插槽卡片');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /脱离插槽卡片/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
    expect(prepareDetachedCard).not.toHaveBeenCalled();

    fireEvent.pointerMove(dragTarget, { pointerId: 1, clientX: 78, clientY: 22 });
    expect(document.querySelector('.drag-card-ghost')).toHaveTextContent('脱离插槽卡片');
    expect(document.querySelector('.drag-card-ghost')).toHaveTextContent('当前阶段：未设置当前阶段');
    await waitFor(() => expect(document.querySelector('.outbound-placeholder')).toBeInTheDocument());
    expect(showDetachedCardAt).not.toHaveBeenCalled();
    fireEvent.pointerUp(dragTarget, { pointerId: 1, clientX: 78, clientY: 22 });

    await waitFor(() => expect(screen.queryByRole('button', { name: /脱离插槽卡片/ })).not.toBeInTheDocument());
    await waitFor(() => expect(openDetachedCardAt).toHaveBeenCalledTimes(1));
  });

  test('keeps the drag ghost visible until a console card is dropped outside the list', async () => {
    localStorage.clear();
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(prepareDetachedCard).mockClear();
    vi.mocked(openDetachedCardAt).mockClear();
    vi.mocked(showDetachedCardAt).mockClear();
    vi.mocked(moveDetachedCardTo).mockClear();
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1000);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '拖出后可见');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /拖出后可见/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 4, clientX: 20, clientY: 20 });
    expect(prepareDetachedCard).not.toHaveBeenCalled();

    fireEvent.pointerMove(dragTarget, { pointerId: 4, clientX: 70, clientY: 22 });

    expect(showDetachedCardAt).not.toHaveBeenCalled();
    expect(document.querySelector('.drag-card-ghost')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /拖出后可见/ })).toBeInTheDocument();

    fireEvent.pointerMove(dragTarget, { pointerId: 4, clientX: 85, clientY: 28 });

    expect(moveDetachedCardTo).not.toHaveBeenCalled();
    fireEvent.pointerUp(dragTarget, { pointerId: 4, clientX: 85, clientY: 28 });

    await waitFor(() => expect(openDetachedCardAt).toHaveBeenCalledTimes(1));
  });

  test('keeps the released ghost visible until the detached window opens', async () => {
    localStorage.clear();
    vi.spyOn(window, 'open').mockReturnValue(null);
    let finishOpen: (() => void) | undefined;
    vi.mocked(openDetachedCardAt).mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          finishOpen = () => resolve(true);
        })
    );
    mockWindowScreenOrigin(0, 0);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '等待弹出保持可见');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /等待弹出保持可见/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 12, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(dragTarget, { pointerId: 12, clientX: 90, clientY: 25 });
    fireEvent.pointerUp(dragTarget, { pointerId: 12, clientX: 120, clientY: 30 });

    await waitFor(() => expect(openDetachedCardAt).toHaveBeenCalledTimes(1));
    expect(document.querySelector('.drag-card-ghost')).toHaveTextContent('等待弹出保持可见');
    expect(document.querySelector('.drag-card-ghost')).toHaveClass('is-opening');

    await act(async () => {
      finishOpen?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.queryByRole('button', { name: /等待弹出保持可见/ })).not.toBeInTheDocument());
    expect(document.querySelector('.drag-card-ghost')).not.toBeInTheDocument();
  });

  test('uses the pointer-up coordinates when opening a card dropped outside the console', async () => {
    localStorage.clear();
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(openDetachedCardAt).mockClear();
    mockWindowScreenOrigin(0, 0);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '松手位置开窗');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /松手位置开窗/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 10, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(dragTarget, { pointerId: 10, clientX: 70, clientY: 22 });
    fireEvent.pointerUp(dragTarget, { pointerId: 10, clientX: 110, clientY: 50 });

    await waitFor(() => expect(openDetachedCardAt).toHaveBeenCalledWith(expect.any(String), 90, 30));
  });

  test('keeps a card in the console if opening the detached window fails', async () => {
    localStorage.clear();
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(openDetachedCardAt).mockRejectedValueOnce(new Error('native open failed'));
    mockWindowScreenOrigin(0, 0);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '开窗失败仍留在控制台');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /开窗失败仍留在控制台/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 6, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(dragTarget, { pointerId: 6, clientX: 90, clientY: 25 });
    fireEvent.pointerUp(dragTarget, { pointerId: 6, clientX: 120, clientY: 30 });

    await waitFor(() => expect(openDetachedCardAt).toHaveBeenCalledTimes(1));
    expect(document.querySelector('.drag-card-ghost')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /开窗失败仍留在控制台/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /开窗失败仍留在控制台/ }).closest('article')).toHaveClass('is-recalled');
    const savedState = JSON.parse(localStorage.getItem('notehelper.state') ?? '{}') as NoteHelperState;
    expect(savedState.cards[0]).toMatchObject({ goal: '开窗失败仍留在控制台', placement: 'slot' });
  });

  test('does not prepare hidden detached windows while hovering slot cards', async () => {
    localStorage.clear();
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(prepareDetachedCard).mockClear();
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '不再隐藏预热');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /不再隐藏预热/ });
    fireEvent.pointerEnter(card.closest('article') as HTMLElement, { pointerId: 6, clientX: 20, clientY: 20 });

    expect(prepareDetachedCard).not.toHaveBeenCalled();
  });

  test('reorders slot cards when a console card is dropped inside the card list', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '卡片一', 'slot', 1000),
        cardFixture('card_2', '卡片二', 'slot', 2000)
      ],
      nodes: [],
      edges: []
    });
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [
      { top: 120, bottom: 174, height: 54 },
      { top: 180, bottom: 234, height: 54 }
    ]);

    const firstCard = screen.getByRole('button', { name: /卡片一/ }).closest('article') as HTMLElement;
    fireEvent.pointerDown(firstCard, { button: 0, pointerId: 7, clientX: 20, clientY: 140 });
    vi.mocked(showDetachedCardAt).mockClear();
    fireEvent.pointerMove(firstCard, { pointerId: 7, clientX: 24, clientY: 230 });
    expect(showDetachedCardAt).not.toHaveBeenCalled();
    fireEvent.pointerUp(firstCard, { pointerId: 7, clientX: 24, clientY: 230 });

    await waitFor(() => {
      expect(Array.from(list.querySelectorAll('.console-card-text')).map((button) => button.textContent)).toEqual([
        expect.stringContaining('卡片二'),
        expect.stringContaining('卡片一')
      ]);
    });
  });

  test('moves the outbound placeholder to the internal reorder target instead of leaving an empty original slot', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '原上方卡片', 'slot', 1000),
        cardFixture('card_2', '原下方卡片', 'slot', 2000)
      ],
      nodes: [],
      edges: []
    });
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [
      { top: 120, bottom: 174, height: 54 },
      { top: 180, bottom: 234, height: 54 }
    ]);

    const firstCard = screen.getByRole('button', { name: /原上方卡片/ }).closest('article') as HTMLElement;
    fireEvent.pointerDown(firstCard, { button: 0, pointerId: 8, clientX: 20, clientY: 140 });
    fireEvent.pointerMove(firstCard, { pointerId: 8, clientX: 24, clientY: 230 });

    await waitFor(() => expect(document.querySelector('.outbound-placeholder')).toBeInTheDocument());
    expect(Array.from(list.children).map((child) => child.className)).toEqual([
      expect.stringContaining('console-card'),
      expect.stringContaining('console-card'),
      expect.stringContaining('dock-placeholder outbound-placeholder')
    ]);
  });

  test('closes a temporary floating card when dragged back into the console and cancelled', async () => {
    localStorage.clear();
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(showDetachedCardAt).mockClear();
    vi.mocked(hideDetachedCard).mockClear();
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(100);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(100);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '拖回取消');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /拖回取消/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 5, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(dragTarget, { pointerId: 5, clientX: 130, clientY: 24 });
    expect(showDetachedCardAt).not.toHaveBeenCalled();

    fireEvent.pointerCancel(dragTarget, { pointerId: 5, clientX: 80, clientY: 24 });

    expect(hideDetachedCard).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /拖回取消/ })).toBeInTheDocument();
  });

  test('keeps short pointer movement as a normal card click', async () => {
    localStorage.clear();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '仍然按点击处理');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /仍然按点击处理/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 2, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(dragTarget, { pointerId: 2, clientX: 42, clientY: 25 });
    fireEvent.pointerUp(dragTarget, { pointerId: 2, clientX: 42, clientY: 25 });

    expect(open).not.toHaveBeenCalled();

    await userEvent.click(card);

    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
  });

  test('does not hide a console card when it is only selected or moved below the drag threshold', async () => {
    localStorage.clear();
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '轻触不消失');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /轻触不消失/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 13, clientX: 20, clientY: 20 });

    expect(dragTarget).not.toHaveClass('is-dragging-origin');
    expect(document.querySelector('.drag-card-ghost')).not.toBeInTheDocument();

    fireEvent.pointerMove(dragTarget, { pointerId: 13, clientX: 42, clientY: 25 });

    expect(dragTarget).not.toHaveClass('is-dragging-origin');
    expect(document.querySelector('.drag-card-ghost')).not.toBeInTheDocument();

    fireEvent.pointerUp(dragTarget, { pointerId: 13, clientX: 42, clientY: 25 });

    expect(screen.getByRole('button', { name: /轻触不消失/ })).toBeInTheDocument();
  });

  test('shows the original card again when a dragged console card returns inside the list', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    await renderConsoleWithState({
      cards: [cardFixture('card_1', '拖回列表内不消失', 'slot', 1000)],
      nodes: [],
      edges: []
    });
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    const card = screen.getByRole('button', { name: /拖回列表内不消失/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 14, clientX: 20, clientY: 140 });
    fireEvent.pointerMove(dragTarget, { pointerId: 14, clientX: 360, clientY: 140 });

    expect(dragTarget).toHaveClass('is-dragging-origin');
    expect(document.querySelector('.drag-card-ghost')).toBeInTheDocument();

    fireEvent.pointerMove(dragTarget, { pointerId: 14, clientX: 80, clientY: 140 });

    expect(dragTarget).not.toHaveClass('is-dragging-origin');
    expect(document.querySelector('.drag-card-ghost')).not.toBeInTheDocument();

    fireEvent.pointerUp(dragTarget, { pointerId: 14, clientX: 80, clientY: 140 });

    expect(screen.getByRole('button', { name: /拖回列表内不消失/ })).toBeInTheDocument();
  });

  test('does not edit a card goal by double clicking the goal text', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '初始目标');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    await userEvent.dblClick(screen.getByRole('button', { name: /初始目标/ }));

    expect(screen.queryByLabelText('目标')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /初始目标/ })).toBeInTheDocument();
  });

  test('edits a card goal from the edit icon', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '图标修改目标');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    await userEvent.click(screen.getByRole('button', { name: '修改目标' }));

    expect(screen.getByLabelText('目标')).toHaveValue('图标修改目标');
    expect(screen.queryByText('目标')).not.toBeInTheDocument();
    expect(document.querySelector('.new-card-form')).not.toBeInTheDocument();
    expect(screen.getByLabelText('目标').closest('.console-card')).toBeInTheDocument();
  });

  test('keeps console cards neutral until hover instead of selecting the first card', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '默认中性色一', 'slot', 1000),
        cardFixture('card_2', '默认中性色二', 'slot', 2000)
      ],
      nodes: [],
      edges: []
    });

    const cards = Array.from(document.querySelectorAll('.console-card'));
    expect(cards).toHaveLength(2);
    cards.forEach((card) => expect(card).not.toHaveClass('is-selected'));
  });

  test('chooses a single card color independently from the card palette', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '单独变色一', 'slot', 1000),
        cardFixture('card_2', '单独变色二', 'slot', 2000)
      ],
      nodes: [],
      edges: []
    });

    const firstCard = screen.getByRole('button', { name: /单独变色一/ }).closest('article') as HTMLElement;
    const secondCard = screen.getByRole('button', { name: /单独变色二/ }).closest('article') as HTMLElement;

    await userEvent.click(within(firstCard).getByRole('button', { name: '选择卡片颜色' }));
    await userEvent.click(within(firstCard).getByRole('button', { name: '卡片颜色：红色' }));

    await waitFor(() => expect(firstCard).toHaveClass('card-color-blocked'));
    expect(secondCard).toHaveClass('card-color-active');
  });

  test('keeps a threshold-crossed drag in the dock when pointer dragging is cancelled before drop', async () => {
    localStorage.clear();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '不打开窗口');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /不打开窗口/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 3, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(dragTarget, { pointerId: 3, clientX: 90, clientY: 20 });
    fireEvent.pointerCancel(dragTarget, { pointerId: 3, clientX: 90, clientY: 20 });

    expect(open).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /不打开窗口/ })).toBeInTheDocument();
  });

  test('switches to an inline trash view from the toolbar instead of opening a dialog', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '从搜索栏进入回收站');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    await userEvent.click(screen.getByRole('button', { name: '删除卡片' }));

    expect(screen.queryByText('查看')).not.toBeInTheDocument();
    expect(screen.queryByText(/^回收站 1$/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '打开回收站' }));

    expect(screen.queryByRole('dialog', { name: '回收站' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '返回卡片列表' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '回收站' })).toBeInTheDocument();
    expect(screen.getByText('从搜索栏进入回收站')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '恢复卡片' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '彻底删除卡片' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '恢复全部' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清空回收站' })).toBeInTheDocument();
  });

  test('marks cards complete and shows them in a persistent completed view', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '完成后归档');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    await userEvent.click(screen.getByRole('button', { name: '标记完成' }));

    expect(screen.queryByText('完成后归档')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '打开已完成卡片' }));

    expect(screen.getByRole('button', { name: '返回卡片列表' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '已完成' })).toBeInTheDocument();
    expect(screen.getByText('完成后归档')).toBeInTheDocument();
    expect(screen.getByText(/完成于/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '恢复为进行中' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '清空回收站' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '恢复为进行中' }));
    expect(screen.getByText('已完成为空')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '返回卡片列表' }));
    expect(screen.getByText('完成后归档')).toBeInTheDocument();
  });

  test('places create and trash actions beside the search box without a bottom create area', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    expect(await screen.findByLabelText('搜索卡片')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新增卡片' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开已完成卡片' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开回收站' })).toBeInTheDocument();
    expect(document.querySelector('.create-card-button')).not.toBeInTheDocument();
  });

  test('does not mark the trash button when trash contains cards', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '回收站有内容也保持普通按钮');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    await userEvent.click(screen.getByRole('button', { name: '删除卡片' }));

    expect(screen.getByRole('button', { name: '打开回收站' })).not.toHaveClass('has-trash');
  });

  test('lists searchable slot cards by persisted slot order', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_2', '第二个可搜索目标', 'slot', 2000),
        cardFixture('card_1', '第一个可搜索目标', 'slot', 1000),
        cardFixture('card_3', '可搜索但已脱离', 'detached', 500)
      ],
      nodes: [],
      edges: []
    });

    await userEvent.type(screen.getByLabelText('搜索卡片'), '可搜索');

    expect(Array.from(document.querySelectorAll('.console-card-text strong')).map((item) => item.textContent)).toEqual([
      '第一个可搜索目标',
      '第二个可搜索目标'
    ]);
  });

  test('restores detached cards with saved screen coordinates when the console loads', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);

    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '控制台卡片', 'slot', 1000),
        {
          ...cardFixture('card_2', '恢复独立卡片', 'detached', 2000),
          detachedPosition: { x: 420, y: 240 }
        }
      ],
      nodes: [],
      edges: []
    });

    await waitFor(() => expect(openDetachedCardAt).toHaveBeenCalledWith('card_2', 420, 240));
  });

  test('shows a dock placeholder when a detached card is dragged over the card list', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '第一张插槽卡', 'slot', 1000),
        cardFixture('card_2', '等待拖回的卡片', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    });
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDragMove({ cardId: 'card_2', screenX: 80, screenY: 125, height: 54 });

    expect(list).toHaveClass('is-dock-over');
    const placeholder = document.querySelector('.dock-placeholder') as HTMLElement;
    expect(placeholder).toBeInTheDocument();
    expect(placeholder).toHaveStyle({ height: '54px' });
  });

  test('uses screen coordinates for dock hit testing when the console window is offset', async () => {
    mockWindowScreenOrigin(400, 300);
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '偏移窗口内的插槽卡', 'slot', 1000),
        cardFixture('card_2', '偏移窗口拖回卡片', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    });
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDragMove({ cardId: 'card_2', screenX: 480, screenY: 425, height: 54 });

    expect(list).toHaveClass('is-dock-over');
    expect(document.querySelector('.dock-placeholder')).toBeInTheDocument();
  });

  test('docks a detached card into the list order when dropped over the card list', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '第一张插槽卡', 'slot', 1000),
        cardFixture('card_2', '拖回后可见', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    });
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    expect(screen.queryByText('拖回后可见')).not.toBeInTheDocument();

    await dispatchDetachedDragMove({ cardId: 'card_2', screenX: 80, screenY: 190, height: 54 });
    await dispatchDetachedDrop({ cardId: 'card_2', screenX: 80, screenY: 190 });

    expect(await screen.findByText('拖回后可见')).toBeInTheDocument();
    expect(document.querySelector('.dock-placeholder')).not.toBeInTheDocument();
    expect(list).not.toHaveClass('is-dock-over');
  });

  test('docks a detached card on drop even when no prior drag move placeholder was received', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '已有插槽卡', 'slot', 1000),
        cardFixture('card_2', '直接松手拖回', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    });
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDrop({ cardId: 'card_2', screenX: 80, screenY: 190 });

    expect(await screen.findByText('直接松手拖回')).toBeInTheDocument();
    expect(document.querySelector('.dock-placeholder')).not.toBeInTheDocument();
  });

  test('docks a detached card when the card rectangle overlaps the list even if the cursor is outside', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '矩形命中插槽卡', 'slot', 1000),
        cardFixture('card_2', '矩形拖回卡片', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    });
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDrop({
      cardId: 'card_2',
      screenX: 0,
      screenY: 90,
      left: 20,
      top: 126,
      width: 292,
      height: 54
    });

    expect(await screen.findByText('矩形拖回卡片')).toBeInTheDocument();
  });

  test('confirms docking after a successful screen-coordinate drop', async () => {
    mockWindowScreenOrigin(400, 300);
    vi.mocked(emitDetachedCardDockConfirm).mockClear();
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '确认前插槽卡', 'slot', 1000),
        cardFixture('card_2', '确认拖回卡片', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    });
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDragMove({ cardId: 'card_2', screenX: 480, screenY: 490, height: 54 });
    await dispatchDetachedDrop({ cardId: 'card_2', screenX: 480, screenY: 490 });

    expect(await screen.findByText('确认拖回卡片')).toBeInTheDocument();
    expect(emitDetachedCardDockConfirm).toHaveBeenCalledWith({ cardId: 'card_2' });
  });

  test('docks a recalled detached card from the console window', async () => {
    let recallHandler: ((payload: { cardId: string }) => void) | undefined;
    vi.mocked(onDetachedCardRecall).mockImplementation(async (handler) => {
      recallHandler = handler;
      return vi.fn();
    });
    vi.mocked(emitDetachedCardDockConfirm).mockClear();

    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '控制台卡片', 'slot', 1000),
        cardFixture('card_2', '待收回卡片', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    });

    await waitFor(() => expect(onDetachedCardRecall).toHaveBeenCalled());
    await act(async () => {
      recallHandler?.({ cardId: 'card_2' });
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByText('待收回卡片')).toBeInTheDocument());
    expect(emitDetachedCardDockConfirm).toHaveBeenCalledWith({ cardId: 'card_2' });
  });

  test('does not confirm docking when the dropped card is already deleted', async () => {
    vi.mocked(emitDetachedCardDockConfirm).mockClear();
    const deletedDetachedCard = {
      ...cardFixture('card_2', '已删除拖回卡片', 'detached', 2000),
      sync: {
        deviceId: null,
        revision: 2,
        updatedAt: '2026-05-17T00:00:00.000Z',
        deletedAt: '2026-05-17T01:00:00.000Z'
      }
    };
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '保留插槽卡', 'slot', 1000),
        deletedDetachedCard
      ],
      nodes: [],
      edges: []
    });
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDragMove({ cardId: 'card_2', screenX: 80, screenY: 190, height: 54 });
    await dispatchDetachedDrop({ cardId: 'card_2', screenX: 80, screenY: 190 });

    expect(screen.queryByText('已删除拖回卡片')).not.toBeInTheDocument();
    expect(emitDetachedCardDockConfirm).not.toHaveBeenCalled();
    expect(document.querySelector('.dock-placeholder')).not.toBeInTheDocument();
  });

  test('docks before a filtered visible card at its full slot index', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_a', '隐藏 A', 'slot', 1000),
        cardFixture('card_b', '筛选目标 B', 'slot', 2000),
        cardFixture('card_c', '隐藏 C', 'slot', 3000),
        cardFixture('card_d', '筛选目标 D', 'detached', 4000)
      ],
      nodes: [],
      edges: []
    });
    await userEvent.type(screen.getByLabelText('搜索卡片'), '筛选目标');
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDragMove({ cardId: 'card_d', screenX: 80, screenY: 125, height: 54 });
    await dispatchDetachedDrop({ cardId: 'card_d', screenX: 80, screenY: 125 });
    await screen.findByText('筛选目标 D');
    await userEvent.clear(screen.getByLabelText('搜索卡片'));

    expect(Array.from(document.querySelectorAll('.console-card-text strong')).map((item) => item.textContent)).toEqual([
      '隐藏 A',
      '筛选目标 D',
      '筛选目标 B',
      '隐藏 C'
    ]);
  });

  test('docks after a filtered visible card at its next full slot index', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_a', '隐藏 A', 'slot', 1000),
        cardFixture('card_b', '筛选目标 B', 'slot', 2000),
        cardFixture('card_c', '隐藏 C', 'slot', 3000),
        cardFixture('card_d', '筛选目标 D', 'detached', 4000)
      ],
      nodes: [],
      edges: []
    });
    await userEvent.type(screen.getByLabelText('搜索卡片'), '筛选目标');
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDragMove({ cardId: 'card_d', screenX: 80, screenY: 190, height: 54 });
    await dispatchDetachedDrop({ cardId: 'card_d', screenX: 80, screenY: 190 });
    await screen.findByText('筛选目标 D');
    await userEvent.clear(screen.getByLabelText('搜索卡片'));

    expect(Array.from(document.querySelectorAll('.console-card-text strong')).map((item) => item.textContent)).toEqual([
      '隐藏 A',
      '筛选目标 B',
      '筛选目标 D',
      '隐藏 C'
    ]);
  });

  test('uses physical window origin and device scale for dock hit testing when available', async () => {
    mockDevicePixelRatio(2);
    vi.mocked(getCurrentWindowOuterPosition).mockResolvedValue({ x: 1000, y: 800 });
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '物理坐标插槽卡', 'slot', 1000),
        cardFixture('card_2', '物理坐标拖回卡片', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    });
    await waitFor(() => expect(getCurrentWindowOuterPosition).toHaveBeenCalled());
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDragMove({ cardId: 'card_2', screenX: 1160, screenY: 1050, height: 54 });

    expect(list).toHaveClass('is-dock-over');
    expect(document.querySelector('.dock-placeholder')).toBeInTheDocument();
  });

  test('refreshes physical window origin during drag before hit testing', async () => {
    mockDevicePixelRatio(2);
    vi.mocked(getCurrentWindowOuterPosition).mockResolvedValue({ x: 1000, y: 800 });
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '移动后插槽卡', 'slot', 1000),
        cardFixture('card_2', '移动后拖回卡片', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    });
    await waitFor(() => expect(getCurrentWindowOuterPosition).toHaveBeenCalled());
    vi.mocked(getCurrentWindowOuterPosition).mockClear();
    vi.mocked(getCurrentWindowOuterPosition).mockResolvedValue({ x: 1300, y: 900 });
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [{ top: 120, bottom: 174, height: 54 }]);

    await dispatchDetachedDragMove({ cardId: 'card_2', screenX: 1460, screenY: 1150, height: 54 });

    expect(getCurrentWindowOuterPosition).toHaveBeenCalledTimes(1);
    expect(list).toHaveClass('is-dock-over');
    expect(document.querySelector('.dock-placeholder')).toBeInTheDocument();
  });

  test('renders the dock placeholder at the computed insert index', async () => {
    await renderConsoleWithState({
      cards: [
        cardFixture('card_1', '上方卡片', 'slot', 1000),
        cardFixture('card_2', '下方卡片', 'slot', 2000),
        cardFixture('card_3', '拖回到中间', 'detached', 3000)
      ],
      nodes: [],
      edges: []
    });
    const list = document.querySelector('.card-list') as HTMLElement;
    mockCardListGeometry(list, [
      { top: 120, bottom: 174, height: 54 },
      { top: 180, bottom: 234, height: 54 }
    ]);

    await dispatchDetachedDragMove({ cardId: 'card_3', screenX: 80, screenY: 176, height: 40 });

    expect(
      Array.from(list.querySelectorAll('.console-card-text')).map((button) => button.textContent)
    ).toEqual([
      expect.stringContaining('上方卡片'),
      expect.stringContaining('下方卡片')
    ]);
    expect(Array.from(list.children).map((child) => child.className)).toEqual([
      expect.stringContaining('console-card'),
      'dock-placeholder',
      expect.stringContaining('console-card')
    ]);
  });

  test('restores all cards and permanently deletes one card from the inline trash view', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '批量恢复');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    await userEvent.click(screen.getByRole('button', { name: '删除卡片' }));
    await userEvent.click(screen.getByRole('button', { name: '打开回收站' }));
    await userEvent.click(screen.getByRole('button', { name: '恢复全部' }));

    expect(screen.getByText('回收站为空')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '返回卡片列表' }));
    expect(screen.getByText('批量恢复')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '删除卡片' }));
    await userEvent.click(screen.getByRole('button', { name: '打开回收站' }));
    await userEvent.click(screen.getByRole('button', { name: '彻底删除卡片' }));

    expect(screen.getByText('回收站为空')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '返回卡片列表' }));
    expect(screen.queryByText('批量恢复')).not.toBeInTheDocument();
  });
});
