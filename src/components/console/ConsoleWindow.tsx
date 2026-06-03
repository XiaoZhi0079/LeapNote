import { ArrowLeft, CheckCircle2, ClipboardCheck, PanelTopOpen, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { openBoardAfterStateFlush } from '../../app/openBoardAfterStateFlush';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
import {
  closeDetachedCard,
  emitDetachedCardDockConfirm,
  getCurrentWindowOuterPosition,
  getCursorScreenPosition,
  moveDetachedCardTo,
  onDetachedCardDragMove,
  onDetachedCardDrop,
  onDetachedCardRecall,
  openBoard,
  openDetachedCard,
  openDetachedCardAt,
  prepareDetachedCard,
  showDetachedCardAt,
  startDetachedCardNativeDrag,
  waitForDetachedCardReady,
  type DetachedCardDragMovePayload,
  type DetachedCardDropPayload
} from '../../app/windowBridge';
import { searchCards } from '../../domain/mutations';
import { getCompletedCards, getCurrentStageText, getSlotCardsInOrder, getTrackedStagePathText } from '../../domain/selectors';
import type { ColorStatus } from '../../domain/types';
import { WindowShell } from '../shared/WindowShell';

const CARD_REORDER_DRAG_THRESHOLD = 48;
const CARD_DETACH_DRAG_THRESHOLD = 8;
const DETACHED_CARD_WIDTH = 292;
const DETACHED_CARD_HEIGHT = 54;
const DRAG_MOVE_ORIGIN_REFRESH_INTERVAL_MS = 120;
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
  isOutsideCardList: boolean;
  phase: 'dragging' | 'preparing-window' | 'window-ready' | 'native-dragging' | 'opening' | 'failed';
  preparedWindowPosition?: { x: number; y: number };
  preparedWindowInTauri?: boolean;
  cancelDetachedHandoffOnListReturn?: boolean;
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

type DockGeometryCache = {
  cardId: string;
  listRect: ScreenRect;
  cardRects: ScreenRect[];
};

type PreparedDetachedWindow = {
  position: { x: number; y: number };
  openedInTauri: boolean;
};

type ActiveDetachedHandoff = {
  cancelled: boolean;
  started: boolean;
  committed: boolean;
  detachedPosition?: { x: number; y: number };
};

export const ConsoleWindow = () => {
  const {
    state,
    flushStateAction,
    createCardAction,
    updateCardAction,
    detachCardAction,
    updateDetachedCardPositionAction,
    redetachCardAction,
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
  const dockGeometryCacheRef = useRef<DockGeometryCache | null>(null);
  const stateCardsRef = useRef(state.cards);
  const windowPhysicalOriginRef = useRef<{ x: number; y: number } | null>(null);
  const dragMoveOriginRefreshRef = useRef<{ cardId: string | null; refreshedAt: number }>({
    cardId: null,
    refreshedAt: 0
  });
  const consoleStateActionsRef = useRef({
    dockCardAtAction,
    flushStateAction,
    redetachCardAction,
    updateDetachedCardPositionAction
  });
  const restoredDetachedCardIdsRef = useRef<Set<string>>(new Set());
  const preparedDetachedWindowPromisesRef = useRef<Map<string, Promise<PreparedDetachedWindow>>>(new Map());
  const activeDetachedHandoffRef = useRef<Map<string, ActiveDetachedHandoff>>(new Map());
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

  slotCardsRef.current = slotCards;
  cardsRef.current = cards;
  stateCardsRef.current = state.cards;
  consoleStateActionsRef.current = {
    dockCardAtAction,
    flushStateAction,
    redetachCardAction,
    updateDetachedCardPositionAction
  };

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
      const currentState = dockDragStateRef.current;
      if (
        currentState === nextState ||
        (currentState &&
          nextState &&
          currentState.cardId === nextState.cardId &&
          currentState.insertIndex === nextState.insertIndex &&
          currentState.fullInsertIndex === nextState.fullInsertIndex &&
          currentState.placeholderHeight === nextState.placeholderHeight &&
          currentState.isOver === nextState.isOver)
      ) {
        return;
      }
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

    const refreshWindowPhysicalOrigin = async (options: { force?: boolean } = {}) => {
      const nowMs = Date.now();
      if (
        !options.force &&
        windowPhysicalOriginRef.current &&
        nowMs - dragMoveOriginRefreshRef.current.refreshedAt < DRAG_MOVE_ORIGIN_REFRESH_INTERVAL_MS
      ) {
        return;
      }
      const position = await getCurrentWindowOuterPosition();
      windowPhysicalOriginRef.current = position;
      dragMoveOriginRefreshRef.current.refreshedAt = nowMs;
    };

    const getDockGeometry = (cardId: string, options: { force?: boolean } = {}) => {
      const list = cardListRef.current;
      if (!list) return null;
      if (!options.force && dockGeometryCacheRef.current?.cardId === cardId) {
        return dockGeometryCacheRef.current;
      }

      const geometry: DockGeometryCache = {
        cardId,
        listRect: toScreenRect(list.getBoundingClientRect()),
        cardRects: Array.from(list.querySelectorAll<HTMLElement>('.console-card')).map((cardElement) =>
          toScreenRect(cardElement.getBoundingClientRect())
        )
      };
      dockGeometryCacheRef.current = geometry;
      return geometry;
    };

    const isInsideCardList = (screenX: number, screenY: number, listRect: ScreenRect) => {
      return screenX >= listRect.left && screenX <= listRect.right && screenY >= listRect.top && screenY <= listRect.bottom;
    };

    const isPayloadOverCardList = (
      payload: DetachedCardDragMovePayload | DetachedCardDropPayload,
      geometry: DockGeometryCache
    ) => {
      return isInsideCardList(payload.screenX, payload.screenY, geometry.listRect) || intersects(getPayloadRect(payload), geometry.listRect);
    };

    const getInsertIndex = (screenY: number, geometry: DockGeometryCache) => {
      const nextIndex = geometry.cardRects.findIndex((rect) => screenY < rect.top + rect.height / 2);
      return nextIndex === -1 ? geometry.cardRects.length : nextIndex;
    };

    const handleDragMove = async (payload: DetachedCardDragMovePayload) => {
      if (dragStateRef.current?.cardId === payload.cardId && dragStateRef.current.phase === 'native-dragging') {
        const payloadRect = getPayloadRect(payload);
        commitDetachedHandoff(payload.cardId, { x: payloadRect.left, y: payloadRect.top });
        activeDetachedHandoffRef.current.delete(payload.cardId);
        dragStateRef.current = null;
        setDragState(null);
        setOutboundPlaceholder(null);
      }
      const isNewDragSequence = dragMoveOriginRefreshRef.current.cardId !== payload.cardId;
      await refreshWindowPhysicalOrigin({ force: isNewDragSequence });
      dragMoveOriginRefreshRef.current.cardId = payload.cardId;
      const geometry = getDockGeometry(payload.cardId);
      if (!geometry || !isPayloadOverCardList(payload, geometry)) {
        setNextDockDragState(null);
        return;
      }

      const payloadRect = getPayloadRect(payload);
      const insertIndex = getInsertIndex(payloadRect.top + payloadRect.height / 2, geometry);
      setNextDockDragState({
        cardId: payload.cardId,
        insertIndex,
        fullInsertIndex: getFullInsertIndex(insertIndex),
        placeholderHeight: payloadRect.height,
        isOver: true
      });
    };

    const handleDrop = async (payload: DetachedCardDropPayload) => {
      if (dragStateRef.current?.cardId === payload.cardId && dragStateRef.current.phase === 'native-dragging') {
        const payloadRect = getPayloadRect(payload);
        commitDetachedHandoff(payload.cardId, { x: payloadRect.left, y: payloadRect.top });
        activeDetachedHandoffRef.current.delete(payload.cardId);
        dragStateRef.current = null;
        setDragState(null);
      }
      await refreshWindowPhysicalOrigin({ force: true });
      dragMoveOriginRefreshRef.current.cardId = null;
      const geometry = getDockGeometry(payload.cardId, { force: true });
      dockGeometryCacheRef.current = null;
      const currentDockState = dockDragStateRef.current;
      const droppedCard = stateCardsRef.current.find((card) => card.id === payload.cardId);
      const isOverList = geometry ? isPayloadOverCardList(payload, geometry) : false;
      if (
        !droppedCard ||
        droppedCard.sync.deletedAt !== null ||
        !isOverList
      ) {
        if (droppedCard?.placement === 'detached' && droppedCard.sync.deletedAt === null && !isOverList) {
          const payloadRect = getPayloadRect(payload);
          const { updateDetachedCardPositionAction: updateDetachedPosition, flushStateAction: flushState } =
            consoleStateActionsRef.current;
          updateDetachedPosition(payload.cardId, { x: payloadRect.left, y: payloadRect.top });
          await flushState().catch(() => undefined);
        }
        setNextDockDragState(null);
        return;
      }

      const payloadRect = getPayloadRect(payload);
      const fallbackDetachedPosition = { x: payloadRect.left, y: payloadRect.top };
      const insertIndex =
        currentDockState?.cardId === payload.cardId
          ? currentDockState.insertIndex
          : geometry
            ? getInsertIndex(payloadRect.top + payloadRect.height / 2, geometry)
            : 0;
      const fullInsertIndex =
        currentDockState?.cardId === payload.cardId ? currentDockState.fullInsertIndex : getFullInsertIndex(insertIndex);
      const { dockCardAtAction: dockCardAt, flushStateAction: flushState, redetachCardAction: redetachCard } =
        consoleStateActionsRef.current;
      dockCardAt(payload.cardId, fullInsertIndex);
      setNextDockDragState(null);
      try {
        await flushState();
        void emitDetachedCardDockConfirm({ cardId: payload.cardId });
      } catch {
        redetachCard(payload.cardId, fallbackDetachedPosition);
        setRecalledCardId(payload.cardId);
        window.setTimeout(() => setRecalledCardId(null), 850);
      }
    };

    const handleRecall = async (payload: { cardId: string }) => {
      const recalledCard = stateCardsRef.current.find((card) => card.id === payload.cardId);
      if (!recalledCard || recalledCard.sync.deletedAt !== null) return;

      const { dockCardAtAction: dockCardAt, flushStateAction: flushState, redetachCardAction: redetachCard } =
        consoleStateActionsRef.current;
      dockCardAt(payload.cardId, slotCardsRef.current.length);
      setNextDockDragState(null);
      try {
        await flushState();
        void emitDetachedCardDockConfirm({ cardId: payload.cardId });
      } catch {
        if (recalledCard.detachedPosition) {
          redetachCard(payload.cardId, recalledCard.detachedPosition);
        }
        setRecalledCardId(payload.cardId);
        window.setTimeout(() => setRecalledCardId(null), 850);
      }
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
  }, []);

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
      (event.target as HTMLElement).closest('.console-card-actions-hitbox') ||
      (event.target as HTMLElement).closest('.card-color-dot') ||
      (event.target as HTMLElement).closest('.card-color-palette') ||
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
      isOutsideCardList: false,
      phase: 'dragging'
    };
    dragStateRef.current = nextDragState;
    setDragState(nextDragState);
    void prepareDetachedWindowForDrag(nextDragState);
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

  const openDetachedCardAndWaitUntilReady = async (
    cardId: string,
    position?: { x: number; y: number }
  ) => {
    const readyPromise = waitForDetachedCardReady(cardId);
    if (position) {
      const openedInTauri = await openDetachedCardAt(cardId, position.x, position.y);
      if (openedInTauri && !(await readyPromise)) throw new Error('Detached card did not report ready');
      return;
    }

    await openDetachedCard(cardId);
    if (!(await readyPromise)) throw new Error('Detached card did not report ready');
  };

  const clearPreparedDetachedWindow = (cardId: string) => {
    preparedDetachedWindowPromisesRef.current.delete(cardId);
  };

  const closePreparedDetachedWindow = (cardId: string) => {
    const preparePromise = preparedDetachedWindowPromisesRef.current.get(cardId);
    clearPreparedDetachedWindow(cardId);
    if (preparePromise) {
      void preparePromise
        .catch(() => undefined)
        .then(() => closeDetachedCard(cardId))
        .catch(() => undefined);
      return;
    }
    void closeDetachedCard(cardId).catch(() => undefined);
  };

  const prepareDetachedWindowForDrag = (drag: CardDragState) => {
    const existingPromise = preparedDetachedWindowPromisesRef.current.get(drag.cardId);
    if (existingPromise) return existingPromise;

    const preparePromise = (async (): Promise<PreparedDetachedWindow> => {
      await flushStateAction();
      const position = await getDetachedWindowPosition(drag);
      const openedInTauri = await prepareDetachedCard(drag.cardId, position.x, position.y);
      return { position, openedInTauri };
    })();

    preparedDetachedWindowPromisesRef.current.set(drag.cardId, preparePromise);
    void preparePromise
      .then((prepared) => {
        const currentDrag = dragStateRef.current;
        if (currentDrag?.cardId !== drag.cardId) return;
        if (currentDrag.phase === 'dragging') {
          const warmedDrag: CardDragState = {
            ...currentDrag,
            preparedWindowPosition: prepared.position,
            preparedWindowInTauri: prepared.openedInTauri
          };
          dragStateRef.current = warmedDrag;
          setDragState(warmedDrag);
          return;
        }
        if (currentDrag.phase !== 'preparing-window') return;

        const readyDrag: CardDragState = {
          ...currentDrag,
          phase: 'window-ready',
          preparedWindowPosition: prepared.position,
          preparedWindowInTauri: prepared.openedInTauri
        };
        dragStateRef.current = readyDrag;
        setDragState(readyDrag);
        if (readyDrag.isPastThreshold && readyDrag.preparedWindowInTauri) {
          startDetachedNativeHandoff(readyDrag);
        }
      })
      .catch(() => {
        clearPreparedDetachedWindow(drag.cardId);
        const currentDrag = dragStateRef.current;
        if (currentDrag?.cardId !== drag.cardId) return;
        if (currentDrag.phase === 'dragging' || currentDrag.phase === 'native-dragging') return;
        const failedDrag: CardDragState = { ...currentDrag, phase: 'failed' };
        dragStateRef.current = failedDrag;
        setDragState(failedDrag);
      });

    return preparePromise;
  };

  const handoffDragToDetachedWindow = async (drag: CardDragState) => {
    const position = await getDetachedWindowPosition(drag);
    const prepared = await preparedDetachedWindowPromisesRef.current.get(drag.cardId)?.catch(() => null);
    const openedInTauri =
      prepared?.openedInTauri === true ? true : await showDetachedCardAt(drag.cardId, position.x, position.y);
    let hasNativeDrag = false;
    if (openedInTauri) {
      const nativeDragStarted = await startDetachedCardNativeDrag({
        cardId: drag.cardId,
        pointerOffsetX: drag.pointerOffsetX,
        pointerOffsetY: drag.pointerOffsetY,
        width: drag.cardWidth,
        height: drag.cardHeight
      });
      if (!nativeDragStarted) throw new Error('Detached card native drag did not start');
      hasNativeDrag = true;
    }
    return { position, hasNativeDrag };
  };

  const commitDetachedHandoff = (cardId: string, position: { x: number; y: number }) => {
    const handoff = activeDetachedHandoffRef.current.get(cardId);
    if (!handoff || handoff.cancelled || handoff.committed) return false;
    handoff.committed = true;
    restoredDetachedCardIdsRef.current.add(cardId);
    detachCardAction(cardId, position);
    return true;
  };

  const rollbackDetachedHandoff = (cardId: string) => {
    activeDetachedHandoffRef.current.delete(cardId);
    closePreparedDetachedWindow(cardId);
    if (dragStateRef.current?.cardId === cardId) {
      dragStateRef.current = null;
      setDragState(null);
      setOutboundPlaceholder(null);
    }
    setRecalledCardId(cardId);
    window.setTimeout(() => setRecalledCardId(null), 850);
  };

  const cancelPendingDetachedHandoff = (drag: CardDragState) => {
    const handoff = activeDetachedHandoffRef.current.get(drag.cardId);
    if (!handoff) return false;
    handoff.cancelled = true;
    closePreparedDetachedWindow(drag.cardId);
    void closeDetachedCard(drag.cardId).catch(() => false);
    return true;
  };

  const startDetachedNativeHandoff = (drag: CardDragState) => {
    if (activeDetachedHandoffRef.current.has(drag.cardId)) return;
    const handoff: ActiveDetachedHandoff = { cancelled: false, started: false, committed: false };
    activeDetachedHandoffRef.current.set(drag.cardId, handoff);
    const nativeDraggingState: CardDragState = {
      ...drag,
      isPastThreshold: true,
      isOutsideCardList: true,
      phase: 'native-dragging'
    };
    dragStateRef.current = nativeDraggingState;
    setDragState(nativeDraggingState);

    void (async () => {
        if (handoff.cancelled) return false;
        const { position, hasNativeDrag } = await handoffDragToDetachedWindow(nativeDraggingState);
        if (handoff.cancelled) {
          await closeDetachedCard(drag.cardId).catch(() => false);
          return false;
        }
        handoff.started = true;
        handoff.detachedPosition = position;
        clearPreparedDetachedWindow(drag.cardId);
        commitDetachedHandoff(drag.cardId, position);
        activeDetachedHandoffRef.current.delete(drag.cardId);
        if (dragStateRef.current?.cardId === drag.cardId && dragStateRef.current.phase === 'native-dragging') {
          dragStateRef.current = null;
          setDragState(null);
        }
        setOutboundPlaceholder(null);
        return hasNativeDrag ? 'native' : 'fallback';
      })()
      .then((completed) => {
        if (!completed) {
          activeDetachedHandoffRef.current.delete(drag.cardId);
          return;
        }
      })
      .catch(() => {
        if (handoff.cancelled) {
          activeDetachedHandoffRef.current.delete(drag.cardId);
          return;
        }
        rollbackDetachedHandoff(drag.cardId);
      });
  };

  const isPointerInsideCardList = (event: React.PointerEvent<HTMLElement>) => {
    const list = cardListRef.current;
    if (!list) return false;
    const rect = list.getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  };

  const isPointerLeavingCardList = (event: React.PointerEvent<HTMLElement>, drag: CardDragState) => {
    const list = cardListRef.current;
    if (!list) return false;
    const rect = list.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const deltaX = event.clientX - drag.x;
    const deltaY = event.clientY - drag.y;
    const isLeavingLeft = event.clientX < rect.left && deltaX < 0;
    const isLeavingRight = event.clientX > rect.right && deltaX > 0;
    const isLeavingTop = event.clientY < rect.top && deltaY < 0;
    const isLeavingBottom = event.clientY > rect.bottom && deltaY > 0;
    return isLeavingLeft || isLeavingRight || isLeavingTop || isLeavingBottom;
  };

  const wouldDraggedCardBeClippedByWindowShell = (event: React.PointerEvent<HTMLElement>, drag: CardDragState) => {
    const list = cardListRef.current;
    const shell = list?.closest('.window-shell');
    if (!shell) return false;
    const clipRect = shell.getBoundingClientRect();
    if (clipRect.width <= 0 || clipRect.height <= 0) return false;
    const deltaX = event.clientX - drag.x;
    const deltaY = event.clientY - drag.y;
    if (Math.abs(deltaX) <= Math.abs(deltaY)) return false;
    const draggedLeft = event.clientX - drag.pointerOffsetX;
    const draggedRight = draggedLeft + drag.cardWidth;
    return (deltaX < 0 && draggedLeft < clipRect.left) || (deltaX > 0 && draggedRight > clipRect.right);
  };

  const hasHorizontalDetachIntent = (event: React.PointerEvent<HTMLElement>, drag: CardDragState) => {
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    return Math.abs(deltaX) > CARD_DETACH_DRAG_THRESHOLD && Math.abs(deltaX) > Math.abs(deltaY);
  };

  const isCardOwnedByDetachedDrag = (drag: CardDragState | null, cardId: string) =>
    drag?.cardId === cardId &&
    (drag.isOutsideCardList ||
      drag.phase === 'native-dragging' ||
      drag.phase === 'opening' ||
      drag.phase === 'failed');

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

  const moveCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const current = dragStateRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
    const isInsideCardList = isPointerInsideCardList(event);
    const isReturningFromPendingHandoff =
      current.phase === 'native-dragging' &&
      current.cancelDetachedHandoffOnListReturn === true &&
      isInsideCardList &&
      cancelPendingDetachedHandoff(current);
    const hasHorizontalIntent = hasHorizontalDetachIntent(event, current);
    const hasOutboundIntent = isPointerLeavingCardList(event, current) || wouldDraggedCardBeClippedByWindowShell(event, current);
    const shouldOwnAsDetached =
      !isReturningFromPendingHandoff &&
      (hasHorizontalIntent || hasOutboundIntent);
    const isPastThreshold = distance > CARD_REORDER_DRAG_THRESHOLD || shouldOwnAsDetached;
    const isOutsideCardList = !isReturningFromPendingHandoff && (shouldOwnAsDetached || (isPastThreshold && !isInsideCardList));
    const shouldDetachDrag = shouldOwnAsDetached && current.phase === 'dragging';
    const nextPhase = isReturningFromPendingHandoff ? 'preparing-window' : shouldDetachDrag ? 'native-dragging' : current.phase;
    const nextDragState: CardDragState = {
      ...current,
      x: event.clientX,
      y: event.clientY,
      isPastThreshold,
      isOutsideCardList,
      phase: isReturningFromPendingHandoff ? 'dragging' : nextPhase,
      cancelDetachedHandoffOnListReturn: shouldDetachDrag ? hasOutboundIntent && !hasHorizontalIntent : current.cancelDetachedHandoffOnListReturn,
      preparedWindowPosition: isReturningFromPendingHandoff ? undefined : current.preparedWindowPosition,
      preparedWindowInTauri: isReturningFromPendingHandoff ? undefined : current.preparedWindowInTauri
    };

    dragStateRef.current = nextDragState;
    setDragState(nextDragState);

    if (shouldDetachDrag) {
      startDetachedNativeHandoff(nextDragState);
    } else if (!isPastThreshold && (current.phase === 'preparing-window' || current.phase === 'window-ready' || current.phase === 'failed')) {
      closePreparedDetachedWindow(current.cardId);
      const returnedDrag: CardDragState = {
        ...nextDragState,
        phase: 'dragging',
        preparedWindowPosition: undefined,
        preparedWindowInTauri: undefined
      };
      dragStateRef.current = returnedDrag;
      setDragState(returnedDrag);
    } else if (isPastThreshold && current.phase === 'window-ready' && current.preparedWindowInTauri) {
      void getDetachedWindowPosition(nextDragState)
        .then((position) => moveDetachedCardTo(current.cardId, position.x, position.y))
        .catch(() => false);
    }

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
    const currentDrag = dragStateRef.current;
    if (!currentDrag || currentDrag.pointerId !== event.pointerId) return;
    const isInsideCardList = isPointerInsideCardList(event);
    const completedDrag: CardDragState = {
      ...currentDrag,
      x: event.clientX,
      y: event.clientY,
      isOutsideCardList: currentDrag.isPastThreshold && !isInsideCardList
    };
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setOutboundPlaceholder(null);
    if (completedDrag.phase === 'native-dragging') {
      if (isInsideCardList && cancelPendingDetachedHandoff(completedDrag)) {
        dragStateRef.current = null;
        setDragState(null);
        const insertIndex = getVisibleInsertIndexFromClientY(event.clientY, completedDrag.cardId);
        dockCardAtAction(completedDrag.cardId, getFullInsertIndexForVisibleIndex(insertIndex, completedDrag.cardId));
      }
      return;
    }
    if (completedDrag.isPastThreshold && isInsideCardList) {
      closePreparedDetachedWindow(completedDrag.cardId);
      dragStateRef.current = null;
      setDragState(null);
      const insertIndex = getVisibleInsertIndexFromClientY(event.clientY, completedDrag.cardId);
      dockCardAtAction(completedDrag.cardId, getFullInsertIndexForVisibleIndex(insertIndex, completedDrag.cardId));
    } else if (completedDrag.isPastThreshold && !isInsideCardList) {
      skipNextCardClickRef.current = true;
      if (completedDrag.phase === 'failed') {
        closePreparedDetachedWindow(completedDrag.cardId);
        dragStateRef.current = null;
        setDragState(null);
        setRecalledCardId(completedDrag.cardId);
        window.setTimeout(() => setRecalledCardId(null), 850);
        return;
      }
      const openingDrag: CardDragState = { ...completedDrag, isOutsideCardList: true, phase: 'opening' };
      dragStateRef.current = openingDrag;
      setDragState(openingDrag);
      const preparePromise = preparedDetachedWindowPromisesRef.current.get(completedDrag.cardId) ?? prepareDetachedWindowForDrag(completedDrag);
      void preparePromise
        .then(async () => {
          const { position } = await handoffDragToDetachedWindow(completedDrag);
          clearPreparedDetachedWindow(completedDrag.cardId);
          restoredDetachedCardIdsRef.current.add(completedDrag.cardId);
          detachCardAction(completedDrag.cardId, position);
          if (dragStateRef.current?.cardId === completedDrag.cardId && dragStateRef.current.phase === 'opening') {
            dragStateRef.current = null;
            setDragState(null);
          }
        })
        .catch(() => {
          closePreparedDetachedWindow(completedDrag.cardId);
          if (dragStateRef.current?.cardId === completedDrag.cardId) {
            dragStateRef.current = null;
            setDragState(null);
            setOutboundPlaceholder(null);
          }
          setRecalledCardId(completedDrag.cardId);
          window.setTimeout(() => setRecalledCardId(null), 850);
        });
    } else {
      closePreparedDetachedWindow(completedDrag.cardId);
      dragStateRef.current = null;
      setDragState(null);
    }
  };

  const cancelCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const cancelledDrag = dragStateRef.current;
    if (!cancelledDrag || cancelledDrag.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (cancelledDrag.phase === 'native-dragging') {
      cancelPendingDetachedHandoff(cancelledDrag);
    }
    closePreparedDetachedWindow(cancelledDrag.cardId);
    dragStateRef.current = null;
    setDragState(null);
    setOutboundPlaceholder(null);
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
      void (async () => {
        try {
          await flushStateAction();
          if (sourceElement) {
            const position = getScreenPositionFromElement(sourceElement);
            await openDetachedCardAndWaitUntilReady(cardId, position);
            restoredDetachedCardIdsRef.current.add(cardId);
            detachCardAction(cardId, position);
            return;
          }

          await openDetachedCardAndWaitUntilReady(cardId);
          restoredDetachedCardIdsRef.current.add(cardId);
          detachCardAction(cardId);
        } catch {
          setRecalledCardId(cardId);
          window.setTimeout(() => setRecalledCardId(null), 850);
        }
      })();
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

  const openBoardFromCard = async (cardId: string) => {
    await openBoardAfterStateFlush(cardId, flushStateAction, openBoard).catch(() => undefined);
  };

  const activeDetachedDragState =
    dragState && dragState.phase !== 'native-dragging' && isCardOwnedByDetachedDrag(dragState, dragState.cardId)
      ? dragState
      : null;

  return (
    <WindowShell title="跃签" className="console-window">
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
              const isDetachedDragOwner = isCardOwnedByDetachedDrag(dragState, card.id);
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
                      isDetachedDragOwner ? 'is-dragging-origin' : ''
                    } ${recalledCardId === card.id ? 'is-recalled' : ''} ${
                      openColorPaletteCardId === card.id ? 'has-open-palette' : ''
                    } ${isEditingThisCard ? 'is-editing' : ''}`}
                    onPointerDown={(event) => startCardDrag(card, index, currentStage, trackedStagePath, event)}
                    onPointerMove={moveCardDrag}
                    onPointerUp={finishCardDrag}
                    onPointerCancel={cancelCardDrag}
                  >
                    <button
                      aria-label="选择卡片颜色"
                      aria-expanded={openColorPaletteCardId === card.id}
                      className={`status-dot status-${card.colorStatus} card-color-dot`}
                      title="选择卡片颜色"
                      type="button"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() =>
                        setOpenColorPaletteCardId((currentCardId) => (currentCardId === card.id ? null : card.id))
                      }
                    />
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
                        <div className="console-card-actions-hitbox">
                          <div className="console-card-actions">
                            <button aria-label="修改目标" type="button" onClick={() => editCardFromDoubleClick(card.id)}>
                              <Pencil size={15} />
                            </button>
                            <button aria-label="打开画板" type="button" onClick={() => void openBoardFromCard(card.id)}>
                              <PanelTopOpen size={16} />
                            </button>
                            <button aria-label="标记完成" type="button" onClick={() => completeCardAction(card.id)}>
                              <CheckCircle2 size={16} />
                            </button>
                            <button aria-label="删除卡片" type="button" onClick={() => trashCardAction(card.id)}>
                              <Trash2 size={16} />
                            </button>
                          </div>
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

        {activeDetachedDragState && (
          <div
            className={`console-card drag-card-ghost ${activeDetachedDragState.isOutsideCardList ? 'is-detached' : ''} ${
              activeDetachedDragState.phase === 'opening' ? 'is-opening' : ''
            } ${
              activeDetachedDragState.phase === 'failed' ? 'is-failed' : ''
            }`}
            style={{
              left: activeDetachedDragState.x - activeDetachedDragState.pointerOffsetX,
              top: activeDetachedDragState.y - activeDetachedDragState.pointerOffsetY,
              width: activeDetachedDragState.cardWidth,
              height: activeDetachedDragState.cardHeight
            }}
          >
            <span className={`status-dot status-${activeDetachedDragState.colorStatus}`} />
            <span className="console-card-text">
              <strong>{activeDetachedDragState.goal}</strong>
              <span>
                当前阶段：{activeDetachedDragState.currentStage}
                {activeDetachedDragState.trackedStagePath ? ` · 追踪链路：${activeDetachedDragState.trackedStagePath}` : ''}
              </span>
            </span>
          </div>
        )}
      </main>
    </WindowShell>
  );
};
