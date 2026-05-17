import { ArrowLeft, PanelTopOpen, Pin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
import {
  closeCurrentWindow,
  emitDetachedCardDragMove,
  emitDetachedCardDrop,
  getCurrentWindowOuterPosition,
  getCursorScreenPosition,
  markCardRecalled,
  moveCurrentWindowTo,
  onDetachedCardDockConfirm,
  openBoard,
  openConsole,
  setAlwaysOnTop
} from '../../app/windowBridge';
import { getCurrentStageText, getSlotCardsInOrder } from '../../domain/selectors';

type DragState = {
  pointerId: number;
  offsetX: number;
  offsetY: number;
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

export const DetachedCardWindow = ({ cardId }: { cardId: string }) => {
  const { state, dockCardAtAction } = useNoteHelperStore();
  const [isPinned, setIsPinned] = useState(false);
  const dragStateRef = useRef<DragState | null>(null);
  const card = state.cards.find((item) => item.id === cardId);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;

    void onDetachedCardDockConfirm((payload) => {
      if (payload.cardId === cardId) void closeCurrentWindow();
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

  if (!card) return <main className="detached-card-stage">未找到卡片</main>;

  const currentStage = getCurrentStageText(state, cardId);

  const togglePin = async () => {
    const nextPinned = !isPinned;
    setIsPinned(nextPinned);
    await setAlwaysOnTop(nextPinned);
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

    try {
      const [cursor, windowPosition] = await Promise.all([getCursorScreenPosition(), getCurrentWindowOuterPosition()]);
      if (!cursor || !windowPosition) return;

      dragStateRef.current = {
        pointerId,
        offsetX: cursor.x - windowPosition.x,
        offsetY: cursor.y - windowPosition.y
      };
      element.setPointerCapture?.(pointerId);
    } catch {
      dragStateRef.current = null;
    }
  };

  const moveDrag = async (event: React.PointerEvent<HTMLElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    const element = event.currentTarget;

    try {
      const cursor = await getCursorScreenPosition();
      if (!cursor) return;

      const moved = await moveCurrentWindowTo(cursor.x - dragState.offsetX, cursor.y - dragState.offsetY);
      if (!moved) {
        releasePointerCapture(element, dragState.pointerId);
        dragStateRef.current = null;
        return;
      }

      const rect = getDraggedCardRect(cursor, dragState, element);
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
      return;
    }
  };

  const finishDrag = async (event: React.PointerEvent<HTMLElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    const element = event.currentTarget;
    const pointerId = event.pointerId;

    releasePointerCapture(element, pointerId);
    dragStateRef.current = null;

    try {
      const cursor = await getCursorScreenPosition();
      if (!cursor) return;

      const rect = getDraggedCardRect(cursor, dragState, element);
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
    }
  };

  const cancelDrag = (event: React.PointerEvent<HTMLElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;

    releasePointerCapture(event.currentTarget, event.pointerId);
    dragStateRef.current = null;
  };

  return (
    <main className="detached-card-stage">
      <article
        className="console-card detached-card"
        onPointerDown={(event) => void startDrag(event)}
        onPointerMove={(event) => void moveDrag(event)}
        onPointerUp={(event) => void finishDrag(event)}
        onPointerCancel={cancelDrag}
      >
        <span className={`status-dot status-${card.colorStatus}`} />
        <button className="console-card-text" type="button">
          <strong>{card.goal}</strong>
          <span>当前阶段：{currentStage}</span>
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
          <button aria-label="打开画板" type="button" onClick={() => void openBoard(card.id)}>
            <PanelTopOpen size={16} />
          </button>
          <button
            aria-label="收回"
            type="button"
            onClick={() => {
              dockCardAtAction(card.id, getSlotCardsInOrder(state).length);
              markCardRecalled(card.id);
              void openConsole();
            }}
          >
            <ArrowLeft size={16} />
          </button>
        </div>
      </article>
    </main>
  );
};
