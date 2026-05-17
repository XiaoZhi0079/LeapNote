import { ArrowLeft, PanelTopOpen, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
import {
  emitDetachedCardDockConfirm,
  getCurrentWindowOuterPosition,
  getCursorScreenPosition,
  moveDetachedCardTo,
  onDetachedCardDragMove,
  onDetachedCardDrop,
  openBoard,
  openDetachedCard,
  openDetachedCardAt,
  type DetachedCardDragMovePayload,
  type DetachedCardDropPayload
} from '../../app/windowBridge';
import { searchCards } from '../../domain/mutations';
import { getCurrentStageText, getSlotCardsInOrder } from '../../domain/selectors';
import { WindowShell } from '../shared/WindowShell';

const CARD_DRAG_THRESHOLD = 48;
const DETACHED_CARD_DRAG_OFFSET_X = 18;
const DETACHED_CARD_DRAG_OFFSET_Y = 27;

type CardDragState = {
  cardId: string;
  goal: string;
  currentStage: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  pointerId: number;
  isPastThreshold: boolean;
  detachedWindowPhase: 'slot' | 'opening' | 'open';
};

type DockDragState = {
  cardId: string;
  insertIndex: number;
  fullInsertIndex: number;
  placeholderHeight: number;
  isOver: boolean;
};

type ScreenRect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  height: number;
};

export const ConsoleWindow = () => {
  const {
    state,
    createCardAction,
    updateCardAction,
    detachCardAction,
    dockCardAtAction,
    trashCardAction,
    restoreCardAction,
    restoreAllTrashedCardsAction,
    permanentlyDeleteTrashedCardAction,
    permanentlyDeleteAllTrashedCardsAction
  } = useNoteHelperStore();
  const [query, setQuery] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [draftGoal, setDraftGoal] = useState('');
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [isTrashView, setIsTrashView] = useState(false);
  const [recalledCardId, setRecalledCardId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<CardDragState | null>(null);
  const [dockDragState, setDockDragState] = useState<DockDragState | null>(null);
  const cardListRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<CardDragState | null>(null);
  const dockDragStateRef = useRef<DockDragState | null>(null);
  const windowPhysicalOriginRef = useRef<{ x: number; y: number } | null>(null);
  const skipNextCardClickRef = useRef(false);
  const editingCard = state.cards.find((card) => card.id === editingCardId);
  const slotCards = useMemo(() => getSlotCardsInOrder(state), [state]);
  const cards = useMemo(() => {
    const searchableCardIds = new Set(searchCards(state, query).map((card) => card.id));
    return slotCards.filter((card) => searchableCardIds.has(card.id));
  }, [query, slotCards, state]);
  const slotCardsRef = useRef(slotCards);
  const cardsRef = useRef(cards);
  const trashedCards = state.cards.filter((card) => card.sync.deletedAt !== null);

  useEffect(() => {
    slotCardsRef.current = slotCards;
    cardsRef.current = cards;
  }, [cards, slotCards]);

  useEffect(() => {
    const handleRecall = () => {
      const raw = window.localStorage.getItem('notehelper:recalled-card');
      if (!raw) return;
      try {
        const payload = JSON.parse(raw) as { cardId?: string };
        if (!payload.cardId) return;
        setRecalledCardId(payload.cardId);
        window.setTimeout(() => setRecalledCardId(null), 850);
      } catch {
        // Ignore malformed storage from older builds.
      }
    };

    window.addEventListener('storage', handleRecall);
    handleRecall();
    return () => window.removeEventListener('storage', handleRecall);
  }, []);

  useEffect(() => {
    const setNextDockDragState = (nextState: DockDragState | null) => {
      dockDragStateRef.current = nextState;
      setDockDragState(nextState);
    };

    const toScreenRect = (rect: DOMRect): ScreenRect => {
      const physicalOrigin = windowPhysicalOriginRef.current;
      const scale = physicalOrigin ? window.devicePixelRatio : 1;
      const originX = physicalOrigin?.x ?? window.screenX;
      const originY = physicalOrigin?.y ?? window.screenY;
      return {
        left: originX + rect.left * scale,
        right: originX + rect.right * scale,
        top: originY + rect.top * scale,
        bottom: originY + rect.bottom * scale,
        height: rect.height * scale
      };
    };

    const getPayloadRect = (
      payload: DetachedCardDragMovePayload | DetachedCardDropPayload
    ): ScreenRect => {
      const height = payload.height ?? 54;
      const width = payload.width ?? 292;
      const left = payload.left ?? payload.screenX - DETACHED_CARD_DRAG_OFFSET_X;
      const top = payload.top ?? payload.screenY - Math.round(height / 2);
      return {
        left,
        right: left + width,
        top,
        bottom: top + height,
        height
      };
    };

    const intersects = (first: ScreenRect, second: ScreenRect) =>
      first.left < second.right &&
      first.right > second.left &&
      first.top < second.bottom &&
      first.bottom > second.top;

    const getFullInsertIndex = (visibleInsertIndex: number) => {
      const visibleCards = cardsRef.current;
      const fullSlotCards = slotCardsRef.current;
      if (visibleCards.length === 0) return fullSlotCards.length;
      if (visibleInsertIndex <= 0) {
        const firstVisibleFullIndex = fullSlotCards.findIndex((card) => card.id === visibleCards[0].id);
        return firstVisibleFullIndex === -1 ? 0 : firstVisibleFullIndex;
      }
      if (visibleInsertIndex >= visibleCards.length) {
        const lastVisibleFullIndex = fullSlotCards.findIndex(
          (card) => card.id === visibleCards[visibleCards.length - 1].id
        );
        return lastVisibleFullIndex === -1 ? fullSlotCards.length : lastVisibleFullIndex + 1;
      }

      const nextVisibleFullIndex = fullSlotCards.findIndex((card) => card.id === visibleCards[visibleInsertIndex].id);
      return nextVisibleFullIndex === -1 ? fullSlotCards.length : nextVisibleFullIndex;
    };

    const refreshWindowPhysicalOrigin = async () => {
      const position = await getCurrentWindowOuterPosition();
      windowPhysicalOriginRef.current = position;
    };

    const isInsideCardList = (screenX: number, screenY: number) => {
      const list = cardListRef.current;
      if (!list) return false;
      const rect = toScreenRect(list.getBoundingClientRect());
      return screenX >= rect.left && screenX <= rect.right && screenY >= rect.top && screenY <= rect.bottom;
    };

    const isPayloadOverCardList = (payload: DetachedCardDragMovePayload | DetachedCardDropPayload) => {
      const list = cardListRef.current;
      if (!list) return false;
      return isInsideCardList(payload.screenX, payload.screenY) || intersects(getPayloadRect(payload), toScreenRect(list.getBoundingClientRect()));
    };

    const getInsertIndex = (screenY: number) => {
      const list = cardListRef.current;
      if (!list) return 0;
      const cardElements = Array.from(list.querySelectorAll<HTMLElement>('.console-card'));
      const nextIndex = cardElements.findIndex((cardElement) => {
        const rect = toScreenRect(cardElement.getBoundingClientRect());
        return screenY < rect.top + rect.height / 2;
      });
      return nextIndex === -1 ? cardElements.length : nextIndex;
    };

    const handleDragMove = async (payload: DetachedCardDragMovePayload) => {
      await refreshWindowPhysicalOrigin();
      if (!isPayloadOverCardList(payload)) {
        setNextDockDragState(null);
        return;
      }

      const payloadRect = getPayloadRect(payload);
      const insertIndex = getInsertIndex(payloadRect.top + payloadRect.height / 2);
      setNextDockDragState({
        cardId: payload.cardId,
        insertIndex,
        fullInsertIndex: getFullInsertIndex(insertIndex),
        placeholderHeight: payloadRect.height,
        isOver: true
      });
    };

    const handleDrop = async (payload: DetachedCardDropPayload) => {
      await refreshWindowPhysicalOrigin();
      const currentDockState = dockDragStateRef.current;
      const droppedCard = state.cards.find((card) => card.id === payload.cardId);
      const isOverList = isPayloadOverCardList(payload);
      if (
        !droppedCard ||
        droppedCard.sync.deletedAt !== null ||
        !isOverList
      ) {
        setNextDockDragState(null);
        return;
      }

      const payloadRect = getPayloadRect(payload);
      const insertIndex =
        currentDockState?.cardId === payload.cardId
          ? currentDockState.insertIndex
          : getInsertIndex(payloadRect.top + payloadRect.height / 2);
      const fullInsertIndex =
        currentDockState?.cardId === payload.cardId ? currentDockState.fullInsertIndex : getFullInsertIndex(insertIndex);
      dockCardAtAction(payload.cardId, fullInsertIndex);
      setNextDockDragState(null);
      void emitDetachedCardDockConfirm({ cardId: payload.cardId });
    };

    const handleTestDragMove = (event: Event) => {
      void handleDragMove((event as CustomEvent<DetachedCardDragMovePayload>).detail);
    };
    const handleTestDrop = (event: Event) => {
      void handleDrop((event as CustomEvent<DetachedCardDropPayload>).detail);
    };

    let isMounted = true;
    let removeDragMoveBridgeListener: (() => void) | null = null;
    let removeDropBridgeListener: (() => void) | null = null;

    void getCurrentWindowOuterPosition().then((position) => {
      if (isMounted) windowPhysicalOriginRef.current = position;
    });
    void onDetachedCardDragMove(handleDragMove).then((removeListener) => {
      if (isMounted) removeDragMoveBridgeListener = removeListener;
      else removeListener();
    });
    void onDetachedCardDrop(handleDrop).then((removeListener) => {
      if (isMounted) removeDropBridgeListener = removeListener;
      else removeListener();
    });

    window.addEventListener('notehelper:test-detached-card-drag-move', handleTestDragMove);
    window.addEventListener('notehelper:test-detached-card-drop', handleTestDrop);

    return () => {
      isMounted = false;
      removeDragMoveBridgeListener?.();
      removeDropBridgeListener?.();
      window.removeEventListener('notehelper:test-detached-card-drag-move', handleTestDragMove);
      window.removeEventListener('notehelper:test-detached-card-drop', handleTestDrop);
    };
  }, [dockCardAtAction, state.cards]);

  const saveDraft = () => {
    const goal = draftGoal.trim();
    if (!goal) return;

    createCardAction(goal, goal);
    setDraftGoal('');
    setIsCreating(false);
  };

  const startEditing = (cardId: string) => {
    const card = state.cards.find((item) => item.id === cardId);
    if (!card) return;
    setEditingCardId(cardId);
    setDraftGoal(card.goal);
    setIsCreating(false);
  };

  const saveEditing = () => {
    if (!editingCardId) return;
    updateCardAction(editingCardId, draftGoal.trim() || '未命名目标', draftGoal.trim());
    setEditingCardId(null);
    setDraftGoal('');
  };

  const cancelDraft = () => {
    setIsCreating(false);
    setEditingCardId(null);
    setDraftGoal('');
  };

  const startCardDrag = (
    cardId: string,
    goal: string,
    currentStage: string,
    event: React.PointerEvent<HTMLElement>
  ) => {
    if (event.button > 0 || (event.target as HTMLElement).closest('.console-card-actions')) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const nextDragState: CardDragState = {
      cardId,
      goal,
      currentStage,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      isPastThreshold: false,
      detachedWindowPhase: 'slot'
    };
    dragStateRef.current = nextDragState;
    setDragState(nextDragState);
  };

  const getDetachedWindowPosition = async () => {
    const cursor = await getCursorScreenPosition();
    if (!cursor) return null;
    return {
      x: cursor.x - DETACHED_CARD_DRAG_OFFSET_X,
      y: cursor.y - DETACHED_CARD_DRAG_OFFSET_Y
    };
  };

  const openDetachedWindowForDrag = async (cardId: string, pointerId: number) => {
    const position = await getDetachedWindowPosition();
    if (!position) return;

    await openDetachedCardAt(cardId, position.x, position.y);
    const current = dragStateRef.current;
    if (!current || current.pointerId !== pointerId || current.cardId !== cardId) return;

    const nextDragState = { ...current, detachedWindowPhase: 'open' as const };
    dragStateRef.current = nextDragState;
    setDragState(nextDragState);
  };

  const moveDetachedWindowForDrag = async (cardId: string) => {
    const position = await getDetachedWindowPosition();
    if (!position) return;
    await moveDetachedCardTo(cardId, position.x, position.y);
  };

  const moveCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const current = dragStateRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
    const isPastThreshold = distance > CARD_DRAG_THRESHOLD;
    const detachedWindowPhase: CardDragState['detachedWindowPhase'] =
      isPastThreshold && current.detachedWindowPhase === 'slot' ? 'opening' : current.detachedWindowPhase;
    const nextDragState = {
      ...current,
      x: event.clientX,
      y: event.clientY,
      isPastThreshold,
      detachedWindowPhase
    };
    dragStateRef.current = nextDragState;
    setDragState(nextDragState);

    if (!isPastThreshold) return;
    if (current.detachedWindowPhase === 'slot') {
      void openDetachedWindowForDrag(current.cardId, current.pointerId);
      return;
    }
    if (current.detachedWindowPhase === 'open') {
      void moveDetachedWindowForDrag(current.cardId);
    }
  };

  const finishCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const completedDrag = dragStateRef.current;
    if (!completedDrag || completedDrag.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragStateRef.current = null;
    setDragState(null);
    if (completedDrag.isPastThreshold) {
      skipNextCardClickRef.current = true;
      detachCardAction(completedDrag.cardId);
      if (completedDrag.detachedWindowPhase === 'open') {
        void moveDetachedWindowForDrag(completedDrag.cardId);
      } else {
        void getDetachedWindowPosition().then((position) => {
          if (position) void openDetachedCardAt(completedDrag.cardId, position.x, position.y);
          else void openDetachedCard(completedDrag.cardId);
        });
      }
    }
  };

  const cancelCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const cancelledDrag = dragStateRef.current;
    if (!cancelledDrag || cancelledDrag.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragStateRef.current = null;
    setDragState(null);
  };

  const openCardFromClick = (cardId: string) => {
    if (skipNextCardClickRef.current) {
      skipNextCardClickRef.current = false;
      return;
    }
    detachCardAction(cardId);
    void openDetachedCard(cardId);
  };

  return (
    <WindowShell title="NoteHelper" className="console-window">
      <main className="console-body">
        {isTrashView ? (
          <div className="trash-toolbar" aria-label="回收站导航">
            <button
              className="trash-back-button"
              type="button"
              aria-label="返回卡片列表"
              onClick={() => setIsTrashView(false)}
            >
              <ArrowLeft size={15} />
              <span>返回</span>
            </button>
            <h2>回收站</h2>
          </div>
        ) : (
          <div className="console-toolbar">
            <label className="search-box">
              <Search size={16} />
              <input
                aria-label="搜索卡片"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索卡片..."
              />
            </label>
            <button
              className="console-toolbar-button"
              type="button"
              aria-label="新增卡片"
              onClick={() => {
                setIsCreating(true);
                setEditingCardId(null);
                setDraftGoal('');
              }}
            >
              <Plus size={15} />
            </button>
            <button
              className="console-toolbar-button trash-toggle-button"
              type="button"
              aria-label="打开回收站"
              onClick={() => {
                cancelDraft();
                setIsTrashView(true);
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}

        {isTrashView ? (
          <section className="console-view trash-view" aria-label="回收站列表">
            <div className="inline-trash-list">
              {trashedCards.length === 0 && <p className="trash-empty">回收站为空</p>}
              {trashedCards.length > 0 &&
                trashedCards.map((card) => (
                  <article className="trash-card" key={card.id}>
                    <span>
                      <strong>{card.goal}</strong>
                      <em>删除于 {card.sync.deletedAt?.slice(0, 10)}</em>
                    </span>
                    <div className="trash-card-actions">
                      <button
                        type="button"
                        aria-label="恢复卡片"
                        onClick={() => restoreCardAction(card.id)}
                      >
                        <RotateCcw size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label="彻底删除卡片"
                        onClick={() => permanentlyDeleteTrashedCardAction(card.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </article>
                ))}
            </div>
            <div className="trash-bulk-actions">
              <button type="button" disabled={trashedCards.length === 0} onClick={restoreAllTrashedCardsAction}>
                恢复全部
              </button>
              <button
                type="button"
                disabled={trashedCards.length === 0}
                onClick={permanentlyDeleteAllTrashedCardsAction}
              >
                清空回收站
              </button>
            </div>
          </section>
        ) : (
          <div
            className={`console-view card-list ${dockDragState?.isOver ? 'is-dock-over' : ''}`}
            ref={cardListRef}
          >
            {(isCreating || editingCard) && (
              <form
                className="new-card-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (editingCard) saveEditing();
                  else saveDraft();
                }}
              >
                <label>
                  目标
                  <input
                    aria-label="目标"
                    autoFocus
                    value={draftGoal}
                    onChange={(event) => setDraftGoal(event.target.value)}
                    placeholder="输入目标"
                  />
                </label>
                <div>
                  <button type="submit">保存</button>
                  <button type="button" onClick={cancelDraft}>
                    取消
                  </button>
                </div>
              </form>
            )}
            {cards.map((card, index) => {
              const currentStage = getCurrentStageText(state, card.id);
              return (
                <Fragment key={card.id}>
                  {dockDragState?.isOver && dockDragState.insertIndex === index && (
                    <div className="dock-placeholder" style={{ height: dockDragState.placeholderHeight }} />
                  )}
                  <article
                    className={`console-card ${index === 0 ? 'is-selected' : ''} ${
                      dragState?.cardId === card.id ? 'is-dragging-origin' : ''
                    } ${recalledCardId === card.id ? 'is-recalled' : ''}`}
                    onPointerDown={(event) => startCardDrag(card.id, card.goal, currentStage, event)}
                    onPointerMove={moveCardDrag}
                    onPointerUp={finishCardDrag}
                    onPointerCancel={cancelCardDrag}
                  >
                    <span className={`status-dot status-${card.colorStatus}`} />
                    <button
                      className="console-card-text"
                      type="button"
                      onClick={() => openCardFromClick(card.id)}
                    >
                      <strong>{card.goal}</strong>
                      <span>当前阶段：{currentStage}</span>
                    </button>
                    <div className="console-card-actions">
                      <button aria-label="打开画板" type="button" onClick={() => void openBoard(card.id)}>
                        <PanelTopOpen size={16} />
                      </button>
                      <button aria-label="删除卡片" type="button" onClick={() => trashCardAction(card.id)}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </article>
                </Fragment>
              );
            })}
            {dockDragState?.isOver && dockDragState.insertIndex === cards.length && (
              <div className="dock-placeholder" style={{ height: dockDragState.placeholderHeight }} />
            )}
          </div>
        )}

        {dragState && (
          <div
            className={`drag-card-ghost ${dragState.isPastThreshold ? 'is-detached' : ''}`}
            style={{ left: dragState.x, top: dragState.y }}
          >
            <span className="status-dot status-active" />
            <span>
              <strong>{dragState.goal}</strong>
              <em>当前阶段：{dragState.currentStage}</em>
            </span>
          </div>
        )}
      </main>
    </WindowShell>
  );
};
