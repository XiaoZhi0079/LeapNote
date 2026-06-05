import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { cursorPosition, getCurrentWindow, PhysicalPosition } from '@tauri-apps/api/window';

const hasTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const DETACHED_CARD_WINDOW_FEATURES = 'width=292,height=54';
const DETACHED_CARD_DRAG_MOVE_EVENT = 'leapnote:detached-card-drag-move';
const DETACHED_CARD_DROP_EVENT = 'leapnote:detached-card-drop';
const DETACHED_CARD_DOCK_CONFIRM_EVENT = 'leapnote:detached-card-dock-confirm';
const DETACHED_CARD_RECALL_EVENT = 'leapnote:detached-card-recall';
const DETACHED_CARD_READY_EVENT = 'leapnote:detached-card-ready';
const APP_BEFORE_EXIT_EVENT = 'leapnote:app-before-exit';

export type DetachedCardDragMovePayload = {
  cardId: string;
  screenX: number;
  screenY: number;
  left?: number;
  top?: number;
  width?: number;
  height: number;
};
export type DetachedCardDropPayload = {
  cardId: string;
  screenX: number;
  screenY: number;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
};
export type DetachedCardDockConfirmPayload = { cardId: string };
export type DetachedCardRecallPayload = { cardId: string };
export type DetachedCardReadyPayload = { cardId: string };
export type DetachedCardNativeDragInput = {
  cardId: string;
  pointerOffsetX: number;
  pointerOffsetY: number;
  width: number;
  height: number;
  restoreAlwaysOnTop?: boolean;
};

export const openDetachedCard = async (cardId: string): Promise<void> => {
  if (hasTauri()) {
    await invoke('open_card_window', { cardId });
    return;
  }

  window.open(
    `?window=detached-card&cardId=${encodeURIComponent(cardId)}`,
    `detached-card-${cardId}`,
    DETACHED_CARD_WINDOW_FEATURES
  );
};

export const openDetachedCardAt = async (cardId: string, x: number, y: number): Promise<boolean> => {
  if (!hasTauri()) {
    await openDetachedCard(cardId);
    return false;
  }

  await invoke('open_card_window_at', { cardId, x: Math.round(x), y: Math.round(y) });
  return true;
};

export const prepareDetachedCard = async (cardId: string, x: number, y: number): Promise<boolean> => {
  if (!hasTauri()) return false;

  await invoke('prepare_card_window', { cardId, x: Math.round(x), y: Math.round(y) });
  return true;
};

export const showDetachedCardAt = async (cardId: string, x: number, y: number): Promise<boolean> => {
  if (!hasTauri()) {
    await openDetachedCard(cardId);
    return false;
  }

  await invoke('show_card_window_at', { cardId, x: Math.round(x), y: Math.round(y) });
  return true;
};

export const moveDetachedCardTo = async (cardId: string, x: number, y: number): Promise<boolean> => {
  if (!hasTauri()) return false;

  await invoke('move_card_window', { cardId, x: Math.round(x), y: Math.round(y) });
  return true;
};

export const startDetachedCardNativeDrag = async (input: DetachedCardNativeDragInput): Promise<boolean> => {
  if (!hasTauri()) return false;

  await invoke('start_detached_card_native_drag', {
    cardId: input.cardId,
    pointerOffsetX: Math.round(input.pointerOffsetX),
    pointerOffsetY: Math.round(input.pointerOffsetY),
    width: Math.round(input.width),
    height: Math.round(input.height),
    restoreAlwaysOnTop: input.restoreAlwaysOnTop ?? true
  });
  return true;
};

export const hideDetachedCard = async (cardId: string): Promise<boolean> => {
  if (!hasTauri()) return false;

  await invoke('hide_card_window', { cardId });
  return true;
};

export const closeDetachedCard = async (cardId: string): Promise<boolean> => {
  if (!hasTauri()) return false;

  await invoke('close_card_window', { cardId });
  return true;
};

export const openBoard = async (cardId: string): Promise<void> => {
  if (hasTauri()) {
    await invoke('open_board_window', { cardId });
    return;
  }

  window.open(`?window=board&cardId=${encodeURIComponent(cardId)}`, `board-${cardId}`, 'width=800,height=600');
};

export const openConsole = async (): Promise<void> => {
  if (hasTauri()) {
    await invoke('show_console_window');
    return;
  }

  if (window.opener) {
    return;
  }

  window.history.pushState(null, '', '?window=console');
  window.dispatchEvent(new PopStateEvent('popstate'));
};

export const showCurrentWindow = async (): Promise<boolean> => {
  if (!hasTauri()) return false;

  await invoke('show_current_window');
  return true;
};

export const markCardRecalled = (cardId: string): void => {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('leapnote:recalled-card', JSON.stringify({ cardId, at: Date.now() }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'leapnote:recalled-card' }));
};

export const setAlwaysOnTop = async (enabled: boolean): Promise<void> => {
  if (hasTauri()) {
    await invoke('set_current_window_always_on_top', { enabled });
  }
};

export const closeCurrentWindow = async (): Promise<void> => {
  if (hasTauri()) {
    await invoke('close_current_window');
    return;
  }

  if (window.opener) window.close();
};

export const minimizeCurrentWindow = async (): Promise<void> => {
  if (hasTauri()) {
    await invoke('minimize_current_window');
  }
};

export const startDraggingCurrentWindow = async (): Promise<void> => {
  if (hasTauri()) {
    await getCurrentWindow().startDragging();
  }
};

export const confirmCurrentWindowReadyForExit = async (): Promise<boolean> => {
  if (!hasTauri()) return false;

  await invoke('confirm_current_window_ready_for_exit');
  return true;
};

export const getCursorScreenPosition = async (): Promise<{ x: number; y: number } | null> => {
  if (!hasTauri()) return null;

  const position = await cursorPosition();
  return { x: position.x, y: position.y };
};

export const getCurrentWindowOuterPosition = async (): Promise<{ x: number; y: number } | null> => {
  if (!hasTauri()) return null;

  const position = await getCurrentWindow().outerPosition();
  return { x: position.x, y: position.y };
};

export const moveCurrentWindowTo = async (x: number, y: number): Promise<boolean> => {
  if (!hasTauri()) return false;

  await getCurrentWindow().setPosition(new PhysicalPosition(x, y));
  return true;
};

export const emitDetachedCardDragMove = async (payload: DetachedCardDragMovePayload): Promise<boolean> => {
  if (!hasTauri()) return false;

  await emitTo('main', DETACHED_CARD_DRAG_MOVE_EVENT, payload);
  return true;
};

export const emitDetachedCardDrop = async (payload: DetachedCardDropPayload): Promise<boolean> => {
  if (!hasTauri()) return false;

  await emitTo('main', DETACHED_CARD_DROP_EVENT, payload);
  return true;
};

export const emitDetachedCardDockConfirm = async (payload: DetachedCardDockConfirmPayload): Promise<boolean> => {
  if (!hasTauri()) return false;

  await emitTo(`detached-card-${payload.cardId}`, DETACHED_CARD_DOCK_CONFIRM_EVENT, payload);
  return true;
};

export const emitDetachedCardRecall = async (payload: DetachedCardRecallPayload): Promise<boolean> => {
  if (!hasTauri()) return false;

  await emitTo('main', DETACHED_CARD_RECALL_EVENT, payload);
  return true;
};

export const emitDetachedCardReady = async (payload: DetachedCardReadyPayload): Promise<boolean> => {
  if (!hasTauri()) return false;

  await emitTo('main', DETACHED_CARD_READY_EVENT, payload);
  return true;
};

export const onDetachedCardDragMove = async (
  handler: (payload: DetachedCardDragMovePayload) => void
): Promise<() => void> => {
  if (!hasTauri()) return () => undefined;

  return listen<DetachedCardDragMovePayload>(DETACHED_CARD_DRAG_MOVE_EVENT, (event) => handler(event.payload));
};

export const onDetachedCardDrop = async (handler: (payload: DetachedCardDropPayload) => void): Promise<() => void> => {
  if (!hasTauri()) return () => undefined;

  return listen<DetachedCardDropPayload>(DETACHED_CARD_DROP_EVENT, (event) => handler(event.payload));
};

export const onDetachedCardDockConfirm = async (
  handler: (payload: DetachedCardDockConfirmPayload) => void
): Promise<() => void> => {
  if (!hasTauri()) return () => undefined;

  return listen<DetachedCardDockConfirmPayload>(DETACHED_CARD_DOCK_CONFIRM_EVENT, (event) => handler(event.payload));
};

export const onDetachedCardRecall = async (
  handler: (payload: DetachedCardRecallPayload) => void
): Promise<() => void> => {
  if (!hasTauri()) return () => undefined;

  return listen<DetachedCardRecallPayload>(DETACHED_CARD_RECALL_EVENT, (event) => handler(event.payload));
};

export const onDetachedCardReady = async (
  handler: (payload: DetachedCardReadyPayload) => void
): Promise<() => void> => {
  if (!hasTauri()) return () => undefined;

  return listen<DetachedCardReadyPayload>(DETACHED_CARD_READY_EVENT, (event) => handler(event.payload));
};

export const waitForDetachedCardReady = async (cardId: string, timeoutMs = 1600): Promise<boolean> => {
  if (!hasTauri()) return true;

  return new Promise<boolean>((resolve) => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let removeListener: (() => void) | null = null;
    let isResolved = false;
    const finish = (isReady: boolean) => {
      if (isResolved) return;
      isResolved = true;
      if (timeoutId !== null) clearTimeout(timeoutId);
      removeListener?.();
      resolve(isReady);
    };

    timeoutId = setTimeout(() => finish(false), timeoutMs);
    void onDetachedCardReady((payload) => {
      if (payload.cardId === cardId) finish(true);
    }).then((nextRemoveListener) => {
      if (isResolved) nextRemoveListener();
      else removeListener = nextRemoveListener;
    }).catch(() => {
      finish(false);
    });
  });
};

export const onAppBeforeExit = async (handler: () => void | Promise<void>): Promise<() => void> => {
  if (!hasTauri()) return () => undefined;

  return listen(APP_BEFORE_EXIT_EVENT, () => {
    void handler();
  });
};
