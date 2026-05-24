import { ArrowLeft, CheckCircle2, ClipboardCheck, Palette, PanelTopOpen, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
import {
  emitDetachedCardDockConfirm,
  getCurrentWindowOuterPosition,
  getCursorScreenPosition,
  hideDetachedCard,
  moveDetachedCardTo,
  onDetachedCardDragMove,
  onDetachedCardDrop,
  onDetachedCardRecall,
  openBoard,
  openDetachedCard,
  openDetachedCardAt,
  prepareDetachedCard,
  showDetachedCardAt,
  type DetachedCardDragMovePayload,
  type DetachedCardDropPayload
} from '../../app/windowBridge';
import { searchCards } from '../../domain/mutations';
import { getCompletedCards, getCurrentStageText, getSlotCardsInOrder, getTrackedStagePathText } from '../../domain/selectors';
import type { ColorStatus } from '../../domain/types';
import { WindowShell } from '../shared/WindowShell';

const CARD_DRAG_THRESHOLD = 48;
const DETACHED_CARD_WIDTH = 292;
const DETACHED_CARD_HEIGHT = 54;
const CARD_COLOR_OPTIONS: Array<{ status: ColorStatus; label: string }> = [
  { status: 'default', label: '默认' },
  { status: 'active', label: '青色' },
  { status: 'pending', label: '黄色' },
  { status: 'done', label: '绿色' },
  { status: 'blocked', label: '红色' }
];

type CardDragState = {
  cardId: string;
  goal: string;
  currentStage: string;
  trackedStagePath: string;
  colorStatus: ColorStatus;
  slotIndex: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  pointerId: number;
  pointerOffsetX: number;
  pointerOffsetY: number;
  cardWidth: number;
  cardHeight: number;
  isPastThreshold: boolean;
  detachedWindowPhase: 'none' | 'opening' | 'open';
};

type DockDragState = {
  cardId: string;
  insertIndex: number;
  fullInsertIndex: number;
  placeholderHeight: number;
  isOver: boolean;
};

type OutboundPlaceholderState = {
  cardId: string;
  insertIndex: number;
  height: number;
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
    completeCardAction,
    restoreCompletedCardAction,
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
  const [isCompletedView, setIsCompletedView] = useState(false);
  const [recalledCardId, setRecalledCardId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<CardDragState | null>(null);
  const [dockDragState, setDockDragState] = useState<DockDragState | null>(null);
  const [outboundPlaceholder, setOutboundPlaceholder] = useState<OutboundPlaceholderState | null>(null);
  const [openColorPaletteCardId, setOpenColorPaletteCardId] = useState<string | null>(null);
  const cardListRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<CardDragState | null>(null);
  const dockDragStateRef = useRef<DockDragState | null>(null);
  const windowPhysicalOriginRef = useRef<{ x: number; y: number } | null>(null);
  const committedDetachedDragCardIdsRef = useRef<Set<string>>(new Set());
  const restoredDetachedCardIdsRef = useRef<Set<string>>(new Set());
  const skipNextCardClickRef = useRef(false);
  const pendingCardOpenTimerRef = useRef<number | null>(null);
  const slotCards = useMemo(() => getSlotCardsInOrder(state), [state]);
  const cards = useMemo(() => {
    const searchableCardIds = new Set(searchCards(state, query).map((card) => card.id));
    return slotCards.filter((card) => searchableCardIds.has(card.id));
  }, [query, slotCards, state]);
  const slotCardsRef = useRef(slotCards);
  const cardsRef = useRef(cards);
  const trashedCards = state.cards.filter((card) => card.sync.deletedAt !== null);
  const completedCards = useMemo(() => getCompletedCards(state), [state]);

  useEffect(() => {
    slotCardsRef.current = slotCards;
    cardsRef.current = cards;
  }, [cards, slotCards]);

  useEffect(() => {
    state.cards.forEach((card) => {
      if (
        card.sync.deletedAt === null &&
        card.placement === 'detached' &&
        card.detachedPosition &&
        !restoredDetachedCardIdsRef.current.has(card.id)
      ) {
        restoredDetachedCardIdsRef.current.add(card.id);
        void openDetachedCardAt(card.id, card.detachedPosition.x, card.detachedPosition.y);
      }
    });
  }, [state.cards]);

  useEffect(
    () => () => {
      if (pendingCardOpenTimerRef.current !== null) {
        window.clearTimeout(pendingCardOpenTimerRef.current);
      }
    },
    []
  );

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
      const width = payload.width ?? DETACHED_CARD_WIDTH;
      const left = payload.left ?? payload.screenX;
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

    const handleRecall = (payload: { cardId: string }) => {
      const recalledCard = state.cards.find((card) => card.id === payload.cardId);
      if (!recalledCard || recalledCard.sync.deletedAt !== null) return;

      dockCardAtAction(payload.cardId, slotCardsRef.current.length);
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
    let removeRecallBridgeListener: (() => void) | null = null;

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
    void onDetachedCardRecall(handleRecall).then((removeListener) => {
      if (isMounted) removeRecallBridgeListener = removeListener;
      else removeListener();
    });

    window.addEventListener('notehelper:test-detached-card-drag-move', handleTestDragMove);
    window.addEventListener('notehelper:test-detached-card-drop', handleTestDrop);

    return () => {
      isMounted = false;
      removeDragMoveBridgeListener?.();
      removeDropBridgeListener?.();
      removeRecallBridgeListener?.();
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
    const goal = draftGoal.trim() || '未命名目标';
    updateCardAction(editingCardId, goal, goal);
    setEditingCardId(null);
    setDraftGoal('');
  };

  const cancelDraft = () => {
    setIsCreating(false);
    setEditingCardId(null);
    setDraftGoal('');
  };

  const startCardDrag = (
    card: (typeof cards)[number],
    index: number,
    currentStage: string,
    trackedStagePath: string,
    event: React.PointerEvent<HTMLElement>
  ) => {
    if (
      event.button > 0 ||
      (event.target as HTMLElement).closest('.console-card-actions') ||
      (event.target as HTMLElement).closest('.inline-card-edit-form')
    ) {
      return;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    const nextDragState: CardDragState = {
      cardId: card.id,
      goal: card.goal,
      currentStage,
      trackedStagePath,
      colorStatus: card.colorStatus,
      slotIndex: index,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      pointerOffsetX: event.clientX - rect.left,
      pointerOffsetY: event.clientY - rect.top,
      cardWidth: rect.width || DETACHED_CARD_WIDTH,
      cardHeight: rect.height || DETACHED_CARD_HEIGHT,
      isPastThreshold: false,
      detachedWindowPhase: 'none'
    };
    dragStateRef.current = nextDragState;
    setDragState(nextDragState);
    void getDetachedWindowPosition(nextDragState).then((position) => {
      if (position) void prepareDetachedCard(nextDragState.cardId, position.x, position.y);
    });
  };

  const prepareCardWindowFromElement = (cardId: string, element: HTMLElement) => {
    const position = getScreenPositionFromElement(element);
    void prepareDetachedCard(cardId, position.x, position.y);
  };

  const getScreenPositionFromElement = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const scale = windowPhysicalOriginRef.current ? window.devicePixelRatio : 1;
    const originX = windowPhysicalOriginRef.current?.x ?? window.screenX;
    const originY = windowPhysicalOriginRef.current?.y ?? window.screenY;
    return {
      x: originX + rect.left * scale,
      y: originY + rect.top * scale
    };
  };

  const getDetachedWindowPosition = async (drag: CardDragState) => {
    const cursor = await getCursorScreenPosition();
    if (!cursor) {
      const scale = windowPhysicalOriginRef.current ? window.devicePixelRatio : 1;
      const originX = windowPhysicalOriginRef.current?.x ?? window.screenX;
      const originY = windowPhysicalOriginRef.current?.y ?? window.screenY;
      return {
        x: originX + (drag.x - drag.pointerOffsetX) * scale,
        y: originY + (drag.y - drag.pointerOffsetY) * scale
      };
    }
    return {
      x: cursor.x - drag.pointerOffsetX,
      y: cursor.y - drag.pointerOffsetY
    };
  };

  const isPointerInsideCardList = (event: React.PointerEvent<HTMLElement>) => {
    const list = cardListRef.current;
    if (!list) return false;
    const rect = list.getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  };

  const getVisibleInsertIndexFromClientY = (clientY: number, draggedCardId: string) => {
    const list = cardListRef.current;
    if (!list) return 0;
    const cardElements = Array.from(list.querySelectorAll<HTMLElement>('.console-card')).filter(
      (cardElement) => !cardElement.classList.contains('drag-card-ghost') && !cardElement.classList.contains('is-dragging-origin')
    );
    const nextIndex = cardElements.findIndex((cardElement) => {
      const rect = cardElement.getBoundingClientRect();
      return clientY < rect.top + rect.height / 2;
    });
    if (nextIndex !== -1) return nextIndex;
    return cardsRef.current.filter((card) => card.id !== draggedCardId).length;
  };

  const getFullInsertIndexForVisibleIndex = (visibleInsertIndex: number, draggedCardId: string) => {
    const visibleCards = cardsRef.current.filter((card) => card.id !== draggedCardId);
    const fullSlotCards = slotCardsRef.current.filter((card) => card.id !== draggedCardId);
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

  const getOutboundPlaceholderIndex = (visibleInsertIndex: number, drag: CardDragState) =>
    visibleInsertIndex >= drag.slotIndex ? visibleInsertIndex + 1 : visibleInsertIndex;

  const moveDetachedWindowForDrag = async (drag: CardDragState) => {
    const position = await getDetachedWindowPosition(drag);
    if (position) void moveDetachedCardTo(drag.cardId, position.x, position.y);
  };

  const closeDetachedWindowForDrag = (drag: CardDragState) => {
    void hideDetachedCard(drag.cardId);
  };

  const openDetachedWindowForDrag = async (drag: CardDragState) => {
    const position = await getDetachedWindowPosition(drag);
    if (!position) return;
    await showDetachedCardAt(drag.cardId, position.x, position.y);
    const current = dragStateRef.current;
    if (committedDetachedDragCardIdsRef.current.delete(drag.cardId)) {
      return;
    }
    if (
      !current ||
      current.pointerId !== drag.pointerId ||
      current.cardId !== drag.cardId ||
      current.detachedWindowPhase !== 'opening'
    ) {
      void hideDetachedCard(drag.cardId);
      return;
    }
    const nextDragState: CardDragState = {
      ...current,
      detachedWindowPhase: 'open'
    };
    dragStateRef.current = nextDragState;
    setDragState(nextDragState);
  };

  const moveCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const current = dragStateRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
    const isPastThreshold = distance > CARD_DRAG_THRESHOLD;
    let nextDragState: CardDragState = {
      ...current,
      x: event.clientX,
      y: event.clientY,
      isPastThreshold
    };
    const isInsideCardList = isPointerInsideCardList(event);

    if (isPastThreshold && !isInsideCardList) {
      if (current.detachedWindowPhase === 'none') {
        nextDragState = { ...nextDragState, detachedWindowPhase: 'opening' };
        void openDetachedWindowForDrag(nextDragState);
      } else if (current.detachedWindowPhase === 'open') {
        void moveDetachedWindowForDrag(nextDragState);
      }
    } else if (current.detachedWindowPhase !== 'none') {
      closeDetachedWindowForDrag(nextDragState);
      nextDragState = { ...nextDragState, detachedWindowPhase: 'none' };
    }

    dragStateRef.current = nextDragState;
    setDragState(nextDragState);

    if (isPastThreshold) {
      const insertIndex = getVisibleInsertIndexFromClientY(event.clientY, current.cardId);
      setOutboundPlaceholder({
        cardId: current.cardId,
        insertIndex: getOutboundPlaceholderIndex(insertIndex, current),
        height: current.cardHeight
      });
    } else if (!isPastThreshold && current.isPastThreshold) {
      setOutboundPlaceholder(null);
    }
  };

  const finishCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const completedDrag = dragStateRef.current;
    if (!completedDrag || completedDrag.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragStateRef.current = null;
    setDragState(null);
    setOutboundPlaceholder(null);
    const isInsideCardList = isPointerInsideCardList(event);
    if (completedDrag.isPastThreshold && isInsideCardList) {
      const insertIndex = getVisibleInsertIndexFromClientY(event.clientY, completedDrag.cardId);
      dockCardAtAction(completedDrag.cardId, getFullInsertIndexForVisibleIndex(insertIndex, completedDrag.cardId));
      closeDetachedWindowForDrag(completedDrag);
    } else if (completedDrag.isPastThreshold && !isInsideCardList) {
      skipNextCardClickRef.current = true;
      committedDetachedDragCardIdsRef.current.add(completedDrag.cardId);
      restoredDetachedCardIdsRef.current.add(completedDrag.cardId);
      void getDetachedWindowPosition(completedDrag).then((position) => {
        detachCardAction(completedDrag.cardId, position ?? undefined);
        if (completedDrag.detachedWindowPhase === 'open') {
          committedDetachedDragCardIdsRef.current.delete(completedDrag.cardId);
          if (position) void moveDetachedCardTo(completedDrag.cardId, position.x, position.y);
        } else if (completedDrag.detachedWindowPhase === 'none') {
          committedDetachedDragCardIdsRef.current.delete(completedDrag.cardId);
          if (position) void openDetachedCardAt(completedDrag.cardId, position.x, position.y);
          else void openDetachedCard(completedDrag.cardId);
        }
      });
    } else if (completedDrag.detachedWindowPhase !== 'none') {
      closeDetachedWindowForDrag(completedDrag);
    }
  };

  const cancelCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const cancelledDrag = dragStateRef.current;
    if (!cancelledDrag || cancelledDrag.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragStateRef.current = null;
    setDragState(null);
    setOutboundPlaceholder(null);
    if (cancelledDrag.detachedWindowPhase !== 'none') {
      closeDetachedWindowForDrag(cancelledDrag);
    }
  };

  const clearPendingCardOpen = () => {
    if (pendingCardOpenTimerRef.current === null) return;
    window.clearTimeout(pendingCardOpenTimerRef.current);
    pendingCardOpenTimerRef.current = null;
  };

  const openCardFromClick = (cardId: string, sourceElement: HTMLElement | null) => {
    if (skipNextCardClickRef.current) {
      skipNextCardClickRef.current = false;
      return;
    }
    clearPendingCardOpen();
    pendingCardOpenTimerRef.current = window.setTimeout(() => {
      pendingCardOpenTimerRef.current = null;
      if (sourceElement) {
        const position = getScreenPositionFromElement(sourceElement);
        restoredDetachedCardIdsRef.current.add(cardId);
        detachCardAction(cardId, position);
        void openDetachedCardAt(cardId, position.x, position.y);
        return;
      }

      restoredDetachedCardIdsRef.current.add(cardId);
      detachCardAction(cardId);
      void openDetachedCard(cardId);
    }, 180);
  };

  const editCardFromDoubleClick = (cardId: string) => {
    clearPendingCardOpen();
    skipNextCardClickRef.current = false;
    startEditing(cardId);
  };

  const chooseCardColor = (card: (typeof cards)[number], colorStatus: ColorStatus) => {
    updateCardAction(card.id, card.title, card.goal, colorStatus);
    setOpenColorPaletteCardId(null);
  };

  return (
    <WindowShell title="NoteHelper" className="console-window">
      <main className="console-body">
        {isTrashView || isCompletedView ? (
          <div className="trash-toolbar" aria-label="回收站导航">
            <button
              className="trash-back-button"
              type="button"
              aria-label="返回卡片列表"
              onClick={() => {
                setIsTrashView(false);
                setIsCompletedView(false);
              }}
            >
              <ArrowLeft size={15} />
              <span>返回</span>
            </button>
            <h2>{isCompletedView ? '已完成' : '回收站'}</h2>
          </div>
        ) : (
          <div className="console-toolbar-wrap">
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
                className="console-toolbar-button completed-toggle-button"
                type="button"
                aria-label="打开已完成卡片"
                onClick={() => {
                  cancelDraft();
                  setIsTrashView(false);
                  setIsCompletedView(true);
                }}
              >
                <ClipboardCheck size={15} />
              </button>
              <button
                className="console-toolbar-button trash-toggle-button"
                type="button"
                aria-label="打开回收站"
                onClick={() => {
                  cancelDraft();
                  setIsCompletedView(false);
                  setIsTrashView(true);
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
            {isCreating && (
              <form
                className="quick-card-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  saveDraft();
                }}
              >
                <input
                  aria-label="目标"
                  autoFocus
                  value={draftGoal}
                  onChange={(event) => setDraftGoal(event.target.value)}
                  placeholder="输入卡片标题..."
                />
                <button className="quick-card-confirm" type="submit" aria-label="保存">
                  ✓
                </button>
                <button className="quick-card-cancel" type="button" aria-label="取消" onClick={cancelDraft}>
                  ×
                </button>
              </form>
            )}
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
        ) : isCompletedView ? (
          <section className="console-view trash-view completed-view" aria-label="已完成列表">
            <div className="inline-trash-list">
              {completedCards.length === 0 && <p className="trash-empty">已完成为空</p>}
              {completedCards.length > 0 &&
                completedCards.map((card) => (
                  <article className="trash-card completed-card" key={card.id}>
                    <span>
                      <strong>{card.goal}</strong>
                      <em>完成于 {card.updatedAt.slice(0, 10)}</em>
                    </span>
                    <div className="trash-card-actions">
                      <button
                        type="button"
                        aria-label="恢复为进行中"
                        onClick={() => restoreCompletedCardAction(card.id)}
                      >
                        <RotateCcw size={14} />
                      </button>
                    </div>
                  </article>
                ))}
            </div>
          </section>
        ) : (
          <div
            className={`console-view card-list ${dockDragState?.isOver ? 'is-dock-over' : ''}`}
            ref={cardListRef}
          >
            {cards.map((card, index) => {
              const currentStage = getCurrentStageText(state, card.id);
              const trackedStagePath = getTrackedStagePathText(state, card.id);
              const isEditingThisCard = editingCardId === card.id;
              return (
                <Fragment key={card.id}>
                  {outboundPlaceholder && outboundPlaceholder.insertIndex === index && (
                    <div className="dock-placeholder outbound-placeholder" style={{ height: outboundPlaceholder.height }} />
                  )}
                  {dockDragState?.isOver && dockDragState.insertIndex === index && (
                    <div className="dock-placeholder" style={{ height: dockDragState.placeholderHeight }} />
                  )}
                  <article
                    className={`console-card card-color-${card.colorStatus} ${
                      dragState?.cardId === card.id ? 'is-dragging-origin' : ''
                    } ${recalledCardId === card.id ? 'is-recalled' : ''} ${
                      openColorPaletteCardId === card.id ? 'has-open-palette' : ''
                    } ${isEditingThisCard ? 'is-editing' : ''}`}
                    onPointerEnter={(event) => prepareCardWindowFromElement(card.id, event.currentTarget)}
                    onPointerDown={(event) => startCardDrag(card, index, currentStage, trackedStagePath, event)}
                    onPointerMove={moveCardDrag}
                    onPointerUp={finishCardDrag}
                    onPointerCancel={cancelCardDrag}
                  >
                    <span className={`status-dot status-${card.colorStatus}`} />
                    {isEditingThisCard ? (
                      <form
                        className="inline-card-edit-form"
                        onPointerDown={(event) => event.stopPropagation()}
                        onSubmit={(event) => {
                          event.preventDefault();
                          saveEditing();
                        }}
                      >
                        <input
                          aria-label="目标"
                          autoFocus
                          value={draftGoal}
                          onChange={(event) => setDraftGoal(event.target.value)}
                          placeholder="输入卡片标题..."
                        />
                        <button className="inline-card-confirm" type="submit" aria-label="保存">
                          ✓
                        </button>
                        <button className="inline-card-cancel" type="button" aria-label="取消" onClick={cancelDraft}>
                          ×
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          className="console-card-text"
                          type="button"
                          onClick={(event) => {
                            if (event.detail > 1) {
                              clearPendingCardOpen();
                              return;
                            }
                            openCardFromClick(card.id, event.currentTarget.closest('.console-card'));
                          }}
                        >
                          <strong>{card.goal}</strong>
                          <span>
                            当前阶段：{currentStage}
                            {trackedStagePath ? ` · 追踪链路：${trackedStagePath}` : ''}
                          </span>
                        </button>
                        <div className="console-card-actions">
                          <button aria-label="修改目标" type="button" onClick={() => editCardFromDoubleClick(card.id)}>
                            <Pencil size={15} />
                          </button>
                          <button
                            aria-label="选择卡片颜色"
                            aria-expanded={openColorPaletteCardId === card.id}
                            type="button"
                            onClick={() =>
                              setOpenColorPaletteCardId((currentCardId) => (currentCardId === card.id ? null : card.id))
                            }
                          >
                            <Palette size={15} />
                          </button>
                          {openColorPaletteCardId === card.id && (
                            <div className="card-color-palette" aria-label="卡片颜色">
                              {CARD_COLOR_OPTIONS.map((option) => (
                                <button
                                  aria-label={`卡片颜色：${option.label}`}
                                  className={`card-color-swatch card-color-swatch-${option.status} ${
                                    card.colorStatus === option.status ? 'is-active' : ''
                                  }`}
                                  key={option.status}
                                  type="button"
                                  onClick={() => chooseCardColor(card, option.status)}
                                />
                              ))}
                            </div>
                          )}
                          <button aria-label="标记完成" type="button" onClick={() => completeCardAction(card.id)}>
                            <CheckCircle2 size={16} />
                          </button>
                          <button aria-label="打开画板" type="button" onClick={() => void openBoard(card.id)}>
                            <PanelTopOpen size={16} />
                          </button>
                          <button aria-label="删除卡片" type="button" onClick={() => trashCardAction(card.id)}>
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </>
                    )}
                  </article>
                </Fragment>
              );
            })}
            {dockDragState?.isOver && dockDragState.insertIndex === cards.length && (
              <div className="dock-placeholder" style={{ height: dockDragState.placeholderHeight }} />
            )}
            {outboundPlaceholder && outboundPlaceholder.insertIndex >= cards.length && (
              <div className="dock-placeholder outbound-placeholder" style={{ height: outboundPlaceholder.height }} />
            )}
          </div>
        )}

        {dragState && dragState.detachedWindowPhase !== 'open' && (
          <div
            className={`console-card drag-card-ghost ${dragState.isPastThreshold ? 'is-detached' : ''}`}
            style={{
              left: dragState.x - dragState.pointerOffsetX,
              top: dragState.y - dragState.pointerOffsetY,
              width: dragState.cardWidth,
              height: dragState.cardHeight
            }}
          >
            <span className={`status-dot status-${dragState.colorStatus}`} />
            <span className="console-card-text">
              <strong>{dragState.goal}</strong>
              <span>
                当前阶段：{dragState.currentStage}
                {dragState.trackedStagePath ? ` · 追踪链路：${dragState.trackedStagePath}` : ''}
              </span>
            </span>
          </div>
        )}
      </main>
    </WindowShell>
  );
};
