import { ArrowLeft, Palette, PanelTopOpen, Pin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { openBoardAfterStateFlush } from '../../app/openBoardAfterStateFlush';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
import {
  closeCurrentWindow,
  emitDetachedCardDragMove,
  emitDetachedCardDrop,
  emitDetachedCardReady,
  emitDetachedCardRecall,
  getCurrentWindowOuterPosition,
  getCursorScreenPosition,
  markCardRecalled,
  moveCurrentWindowTo,
  onDetachedCardDockConfirm,
  openBoard,
  openConsole,
  setAlwaysOnTop,
  startDetachedCardNativeDrag
} from '../../app/windowBridge';
import { getCurrentStageText, getTrackedStagePathText } from '../../domain/selectors';
import type { ColorStatus } from '../../domain/types';

const CARD_COLOR_OPTIONS: Array<{ status: ColorStatus; label: string }> = [
  { status: 'default', label: '默认' },
  { status: 'active', label: '青色' },
  { status: 'pending', label: '黄色' },
  { status: 'done', label: '绿色' },
  { status: 'blocked', label: '红色' }
];

type DragState = {
  pointerId: number;
  offsetX: number;
  offsetY: number;
  restoreAlwaysOnTop: boolean;
  isNativeLoopActive: boolean;
};

const getDraggedCardRect = (cursor: { x: number; y: number }, dragState: DragState, element: HTMLElement) => {
  const bounds = element.getBoundingClientRect();
  return {
    left: cursor.x - dragState.offsetX,
    top: cursor.y - dragState.offsetY,
    width: bounds.width || 292,
    height: bounds.height || 54
  };
};

const restoreAlwaysOnTop = async (enabled: boolean) => {
  try {
    await setAlwaysOnTop(enabled);
  } catch {
    // The drag has already ended; avoid leaving pointer handling in a failed state.
  }
};

export const DetachedCardWindow = ({ cardId }: { cardId: string }) => {
  const { state, isLoaded, flushStateAction, updateCardAction, updateDetachedCardPositionAction } = useNoteHelperStore();
  const [isPinned, setIsPinned] = useState(true);
  const [isColorPaletteOpen, setIsColorPaletteOpen] = useState(false);
  const dragStateRef = useRef<DragState | null>(null);
  const moveLoopRef = useRef<{
    element: HTMLElement | null;
    isRunning: boolean;
    hasPendingMove: boolean;
    frameId: number | null;
  }>({
    element: null,
    isRunning: false,
    hasPendingMove: false,
    frameId: null
  });
  const card = state.cards.find((item) => item.id === cardId);

  useEffect(() => {
    if (!card || !isLoaded) return;
    void Promise.resolve(emitDetachedCardReady({ cardId })).catch(() => undefined);
  }, [card, cardId, isLoaded]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;

    void onDetachedCardDockConfirm((payload) => {
      if (payload.cardId !== cardId) return;
      void Promise.resolve(closeCurrentWindow()).catch(() => undefined);
    }).then((nextUnlisten) => {
      if (disposed) {
        nextUnlisten();
        return;
      }
      unlisten = nextUnlisten;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [cardId]);

  if (!card && !isLoaded) return <main className="detached-card-stage">正在加载卡片...</main>;
  if (!card) return <main className="detached-card-stage">未找到卡片</main>;

  const currentStage = getCurrentStageText(state, cardId);
  const trackedStagePath = getTrackedStagePathText(state, cardId);

  const togglePin = async () => {
    const nextPinned = !isPinned;
    setIsPinned(nextPinned);
    await setAlwaysOnTop(nextPinned);
  };

  const chooseCardColor = (colorStatus: ColorStatus) => {
    updateCardAction(card.id, card.title, card.goal, colorStatus);
    setIsColorPaletteOpen(false);
  };

  const openBoardFromCard = async () => {
    await openBoardAfterStateFlush(card.id, flushStateAction, openBoard).catch(() => undefined);
  };

  const recallCard = async () => {
    await flushStateAction();
    markCardRecalled(card.id);
    await openConsole();
    await emitDetachedCardRecall({ cardId: card.id });
  };

  const releasePointerCapture = (element: HTMLElement, pointerId: number) => {
    try {
      element.releasePointerCapture?.(pointerId);
    } catch {
      // Pointer capture may already be gone after native window movement.
    }
  };

  const startDrag = async (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.console-card-actions button')) return;

    const element = event.currentTarget;
    const pointerId = event.pointerId;
    element.setPointerCapture?.(pointerId);

    try {
      const [cursor, windowPosition] = await Promise.all([getCursorScreenPosition(), getCurrentWindowOuterPosition()]);
      if (!cursor || !windowPosition) {
        releasePointerCapture(element, pointerId);
        return;
      }

      dragStateRef.current = {
        pointerId,
        offsetX: cursor.x - windowPosition.x,
        offsetY: cursor.y - windowPosition.y,
        restoreAlwaysOnTop: isPinned,
        isNativeLoopActive: false
      };
      await setAlwaysOnTop(true);
      const bounds = element.getBoundingClientRect();
      const nativeDragStarted = await startDetachedCardNativeDrag({
        cardId,
        pointerOffsetX: cursor.x - windowPosition.x,
        pointerOffsetY: cursor.y - windowPosition.y,
        width: bounds.width || 292,
        height: bounds.height || 54,
        restoreAlwaysOnTop: isPinned
      });
      const activeDragState = dragStateRef.current;
      if (activeDragState?.pointerId === pointerId && nativeDragStarted) {
        dragStateRef.current = { ...activeDragState, isNativeLoopActive: true };
      }
    } catch {
      releasePointerCapture(element, pointerId);
      dragStateRef.current = null;
    }
  };

  const runPendingMoveLoop = async () => {
    const loop = moveLoopRef.current;
    loop.frameId = null;
    if (loop.isRunning) {
      loop.hasPendingMove = true;
      return;
    }

    loop.isRunning = true;
    loop.hasPendingMove = true;
    while (loop.hasPendingMove) {
      loop.hasPendingMove = false;
      const dragState = dragStateRef.current;
      const element = loop.element;
      if (!dragState || !element) break;

      try {
        const cursor = await getCursorScreenPosition();
        const activeDragState = dragStateRef.current;
        if (!cursor || !activeDragState || activeDragState.pointerId !== dragState.pointerId) continue;

        const moved = await moveCurrentWindowTo(cursor.x - activeDragState.offsetX, cursor.y - activeDragState.offsetY);
        const latestDragState = dragStateRef.current;
        if (!latestDragState || latestDragState.pointerId !== activeDragState.pointerId) continue;
        if (!moved) {
          releasePointerCapture(element, latestDragState.pointerId);
          dragStateRef.current = null;
          break;
        }

        const rect = getDraggedCardRect(cursor, latestDragState, element);
        await emitDetachedCardDragMove({
          cardId,
          screenX: cursor.x,
          screenY: cursor.y,
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height
        });
      } catch {
        continue;
      }
    }
    loop.isRunning = false;
  };

  const moveDrag = (event: React.PointerEvent<HTMLElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    if (dragState.isNativeLoopActive) return;
    const loop = moveLoopRef.current;
    loop.element = event.currentTarget;
    loop.hasPendingMove = true;
    if (loop.isRunning || loop.frameId !== null) return;

    loop.frameId = window.setTimeout(() => {
      void runPendingMoveLoop();
    }, 16);
  };

  const finishDrag = async (event: React.PointerEvent<HTMLElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    const element = event.currentTarget;
    const pointerId = event.pointerId;

    releasePointerCapture(element, pointerId);
    dragStateRef.current = null;
    if (moveLoopRef.current.frameId !== null) {
      window.clearTimeout(moveLoopRef.current.frameId);
      moveLoopRef.current.frameId = null;
    }
    if (dragState.isNativeLoopActive) return;

    try {
      const cursor = await getCursorScreenPosition();
      if (!cursor) return;

      const rect = getDraggedCardRect(cursor, dragState, element);
      updateDetachedCardPositionAction(cardId, { x: rect.left, y: rect.top });
      await emitDetachedCardDrop({
        cardId,
        screenX: cursor.x,
        screenY: cursor.y,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      });
    } catch {
      return;
    } finally {
      await restoreAlwaysOnTop(dragState.restoreAlwaysOnTop);
    }
  };

  const cancelDrag = (event: React.PointerEvent<HTMLElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;

    releasePointerCapture(event.currentTarget, event.pointerId);
    dragStateRef.current = null;
    if (moveLoopRef.current.frameId !== null) {
      window.clearTimeout(moveLoopRef.current.frameId);
      moveLoopRef.current.frameId = null;
    }
    if (dragState.isNativeLoopActive) return;
    void restoreAlwaysOnTop(dragState.restoreAlwaysOnTop);
  };

  return (
    <main className="detached-card-stage">
      <article
        className={`console-card detached-card card-color-${card.colorStatus}`}
        onPointerDown={(event) => void startDrag(event)}
        onPointerMove={(event) => void moveDrag(event)}
        onPointerUp={(event) => void finishDrag(event)}
        onPointerCancel={cancelDrag}
      >
        <span className={`status-dot status-${card.colorStatus}`} />
        <button className="console-card-text" type="button">
          <strong>{card.goal}</strong>
          <span>
            当前阶段：{currentStage}
            {trackedStagePath ? ` · 追踪链路：${trackedStagePath}` : ''}
          </span>
        </button>
        <div className="console-card-actions">
          <button
            className={isPinned ? 'is-pinned' : ''}
            type="button"
            aria-label="置顶"
            onClick={togglePin}
          >
            <Pin size={16} />
          </button>
          <button
            aria-label="选择卡片颜色"
            aria-expanded={isColorPaletteOpen}
            type="button"
            onClick={() => setIsColorPaletteOpen((current) => !current)}
          >
            <Palette size={16} />
          </button>
          {isColorPaletteOpen && (
            <div className="card-color-palette detached-card-color-palette" aria-label="卡片颜色">
              {CARD_COLOR_OPTIONS.map((option) => (
                <button
                  aria-label={`卡片颜色：${option.label}`}
                  className={`card-color-swatch card-color-swatch-${option.status} ${
                    card.colorStatus === option.status ? 'is-active' : ''
                  }`}
                  key={option.status}
                  type="button"
                  onClick={() => chooseCardColor(option.status)}
                />
              ))}
            </div>
          )}
          <button aria-label="打开画板" type="button" onClick={() => void openBoardFromCard()}>
            <PanelTopOpen size={16} />
          </button>
          <button
            aria-label="收回"
            type="button"
            onClick={() => {
              void recallCard().catch(() => undefined);
            }}
          >
            <ArrowLeft size={16} />
          </button>
        </div>
      </article>
    </main>
  );
};
