import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

const hasTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const DETACHED_CARD_WINDOW_FEATURES = 'width=292,height=54';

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

export const openBoard = async (cardId: string): Promise<void> => {
  if (hasTauri()) {
    await invoke('open_board_window', { cardId });
    return;
  }

  window.open(`?window=board&cardId=${encodeURIComponent(cardId)}`, `board-${cardId}`, 'width=800,height=600');
};

export const openConsole = async (): Promise<void> => {
  if (hasTauri()) {
    await invoke('close_current_window');
    return;
  }

  if (window.opener) {
    window.close();
    return;
  }

  window.history.pushState(null, '', '?window=console');
  window.dispatchEvent(new PopStateEvent('popstate'));
};

export const markCardRecalled = (cardId: string): void => {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('notehelper:recalled-card', JSON.stringify({ cardId, at: Date.now() }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'notehelper:recalled-card' }));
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
