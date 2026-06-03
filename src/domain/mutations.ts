import type {
  BoardEdge,
  BoardNode,
  BoardScene,
  Card,
  CardStatus,
  ColorStatus,
  DetachedPosition,
  NoteHelperState,
  StageCardBlock,
  SyncMeta
} from './types';
import { limitHistoryItemsByBudget, MAX_BOARD_SCENE_HISTORY_ITEMS } from './boardSceneHistoryLimits';

const syncMeta = (now: string): SyncMeta => ({
  deviceId: null,
  revision: 1,
  updatedAt: now,
  deletedAt: null
});

const touchSync = (sync: SyncMeta, now: string, deletedAt = sync.deletedAt): SyncMeta => ({
  ...sync,
  revision: sync.revision + 1,
  updatedAt: now,
  deletedAt
});

const sortOrderStep = 1000;

const cardSortOrder = (card: Card, fallbackIndex: number): number =>
  typeof card.sortOrder === 'number' ? card.sortOrder : (fallbackIndex + 1) * sortOrderStep;

const cardPlacement = (card: Card): 'slot' | 'detached' => card.placement ?? 'slot';

const orderedSlotCards = (cards: Card[]): Card[] =>
  cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => card.sync.deletedAt === null && card.status !== 'completed' && cardPlacement(card) === 'slot')
    .sort((left, right) => cardSortOrder(left.card, left.index) - cardSortOrder(right.card, right.index))
    .map(({ card }) => card);

const nextDockSortOrders = (slotCards: Card[]): Map<string, number> => {
  const orders = new Map<string, number>();
  let previousOrder = 0;

  slotCards.forEach((card, index) => {
    const currentOrder = typeof card.sortOrder === 'number' ? card.sortOrder : null;
    const nextOrder = slotCards.slice(index + 1).find((nextCard) => typeof nextCard.sortOrder === 'number')?.sortOrder;
    const canPreserve =
      currentOrder !== null &&
      currentOrder > previousOrder &&
      (typeof nextOrder !== 'number' || currentOrder < nextOrder);
    const sortOrder = canPreserve
      ? currentOrder
      : typeof nextOrder === 'number' && nextOrder > previousOrder
        ? (previousOrder + nextOrder) / 2
        : previousOrder + sortOrderStep;

    orders.set(card.id, sortOrder);
    previousOrder = sortOrder;
  });

  return orders;
};

const nextCardSortOrder = (cards: Card[]): number =>
  cards.length === 0
    ? sortOrderStep
    : Math.max(...cards.map((card, index) => cardSortOrder(card, index))) + sortOrderStep;

const retentionMs = 30 * 24 * 60 * 60 * 1000;
const boardScenes = (state: NoteHelperState): BoardScene[] => state.boardScenes ?? [];
const stageBlocks = (state: NoteHelperState): StageCardBlock[] => state.stageBlocks ?? [];
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object';

const sceneHasNestedDeleteSnapshotHistory = (sceneJson: unknown): boolean => {
  if (!isRecord(sceneJson) || !Array.isArray(sceneJson.history)) return false;
  return sceneJson.history.some((item) => {
    if (!isRecord(item) || item.kind !== 'delete' || !isRecord(item.previousScene)) return false;
    return Array.isArray(item.previousScene.history) && item.previousScene.history.length > 0;
  });
};

const sceneHistoryRequiresNormalization = (sceneJson: unknown): boolean => {
  if (!isRecord(sceneJson) || !Array.isArray(sceneJson.history)) return false;
  if (sceneHasNestedDeleteSnapshotHistory(sceneJson)) return true;
  if (sceneJson.history.length > MAX_BOARD_SCENE_HISTORY_ITEMS) return true;
  return limitHistoryItemsByBudget(sceneJson.history).length !== sceneJson.history.length;
};

const normalizeBoardSceneHistory = (sceneJson: unknown): unknown => {
  if (!isRecord(sceneJson) || !Array.isArray(sceneJson.history)) return sceneJson;
  let changed = false;
  const history = sceneJson.history.map((item) => {
    if (!isRecord(item) || item.kind !== 'delete' || !isRecord(item.previousScene)) return item;
    const previousHistory = item.previousScene.history;
    if (!Array.isArray(previousHistory) || previousHistory.length === 0) return item;
    changed = true;
    return {
      ...item,
      previousScene: {
        ...item.previousScene,
        history: []
      }
    };
  });
  const limitedHistory = limitHistoryItemsByBudget(history);
  const wasLimited =
    limitedHistory.length !== history.length || limitedHistory.some((item, index) => item !== history[index]);
  return changed || wasLimited ? { ...sceneJson, history: limitedHistory } : sceneJson;
};

export const hasNestedBoardSceneHistory = (state: NoteHelperState): boolean =>
  boardScenes(state).some((scene) => sceneHasNestedDeleteSnapshotHistory(scene.sceneJson));

export const hasBoardSceneHistoryRequiringNormalization = (state: NoteHelperState): boolean =>
  boardScenes(state).some((scene) => sceneHistoryRequiresNormalization(scene.sceneJson));

export type CreateCardInput = {
  id: string;
  title: string;
  goal: string;
  now: string;
  status?: CardStatus;
  colorStatus?: ColorStatus;
};

export const createCard = (state: NoteHelperState, input: CreateCardInput): NoteHelperState => {
  const card: Card = {
    id: input.id,
    title: input.title.trim(),
    goal: input.goal.trim(),
    status: input.status ?? 'active',
    colorStatus: input.colorStatus ?? 'active',
    placement: 'slot',
    sortOrder: nextCardSortOrder(state.cards),
    currentNodeId: null,
    currentStageBlockId: null,
    createdAt: input.now,
    updatedAt: input.now,
    sync: syncMeta(input.now)
  };

  return { ...state, cards: [...state.cards, card] };
};

export const updateCard = (
  state: NoteHelperState,
  cardId: string,
  input: Partial<Pick<Card, 'title' | 'goal' | 'status' | 'colorStatus' | 'currentNodeId' | 'currentStageBlockId'>> & {
    now: string;
  }
): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.id === cardId
      ? {
          ...card,
          ...input,
          title: input.title?.trim() ?? card.title,
          goal: input.goal?.trim() ?? card.goal,
          updatedAt: input.now,
          sync: touchSync(card.sync, input.now)
        }
      : card
  )
});

export const detachCard = (
  state: NoteHelperState,
  cardId: string,
  now: string,
  detachedPosition?: DetachedPosition
): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.id === cardId
      ? {
          ...card,
          placement: 'detached',
          ...(detachedPosition ? { detachedPosition } : {}),
          updatedAt: now,
          sync: touchSync(card.sync, now)
        }
      : card
  )
});

export const updateDetachedCardPosition = (
  state: NoteHelperState,
  cardId: string,
  detachedPosition: DetachedPosition,
  now: string
): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.id === cardId && card.sync.deletedAt === null
      ? {
          ...card,
          placement: 'detached',
          detachedPosition,
          updatedAt: now,
          sync: touchSync(card.sync, now)
        }
      : card
  )
});

export const redetachCard = (
  state: NoteHelperState,
  cardId: string,
  detachedPosition: DetachedPosition,
  now: string
): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.id === cardId && card.sync.deletedAt === null
      ? {
          ...card,
          placement: 'detached',
          detachedPosition,
          updatedAt: now,
          sync: touchSync(card.sync, now)
        }
      : card
  )
});

export const normalizeDetachedCardVisibility = (state: NoteHelperState): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.sync.deletedAt === null && cardPlacement(card) === 'detached' && !card.detachedPosition
      ? {
          ...card,
          placement: 'slot'
        }
      : card
  )
});

export const normalizeNoteHelperState = (state: NoteHelperState): NoteHelperState => ({
  ...state,
  boardScenes: boardScenes(state).map((scene) => ({
    ...scene,
    sceneJson: normalizeBoardSceneHistory(scene.sceneJson)
  })),
  stageBlocks: stageBlocks(state),
  cards: state.cards.map((card) => ({
    ...card,
    currentStageBlockId: card.currentStageBlockId ?? null
  }))
});

export const dockCardAt = (
  state: NoteHelperState,
  cardId: string,
  insertIndex: number,
  now: string
): NoteHelperState => {
  const targetCard = state.cards.find((card) => card.id === cardId);
  if (!targetCard || targetCard.sync.deletedAt !== null) return state;

  const slotCards = orderedSlotCards(state.cards).filter((card) => card.id !== cardId);
  const boundedIndex = Math.max(0, Math.min(insertIndex, slotCards.length));
  const nextSlotCards = [...slotCards.slice(0, boundedIndex), targetCard, ...slotCards.slice(boundedIndex)];
  const nextSlotOrder = nextDockSortOrders(nextSlotCards);
  const nextCards = state.cards.map((card) => {
    const sortOrder = nextSlotOrder.get(card.id);
    if (sortOrder === undefined) return card;
    const placement = 'slot' as const;
    const hasPersistedChange =
      cardPlacement(card) !== placement || card.sortOrder !== sortOrder || card.detachedPosition !== undefined;
    if (!hasPersistedChange) return card;
    const { detachedPosition: _detachedPosition, ...cardWithoutDetachedPosition } = card;

    return {
      ...cardWithoutDetachedPosition,
      placement,
      sortOrder,
      updatedAt: now,
      sync: touchSync(card.sync, now)
    };
  });

  return {
    ...state,
    cards: [
      ...orderedSlotCards(nextCards),
      ...nextCards.filter((card) => card.sync.deletedAt !== null || cardPlacement(card) !== 'slot')
    ]
  };
};

export const searchCards = (state: NoteHelperState, query: string): Card[] => {
  const normalized = query.trim().toLowerCase();
  const activeCards = state.cards.filter((card) => card.sync.deletedAt === null && card.status !== 'completed');
  if (!normalized) return activeCards;
  return activeCards.filter(
    (card) => card.title.toLowerCase().includes(normalized) || card.goal.toLowerCase().includes(normalized)
  );
};

export const completeCard = (state: NoteHelperState, cardId: string, now: string): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.id === cardId && card.sync.deletedAt === null
      ? {
          ...card,
          status: 'completed',
          updatedAt: now,
          sync: touchSync(card.sync, now)
        }
      : card
  )
});

export const restoreCompletedCard = (state: NoteHelperState, cardId: string, now: string): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.id === cardId && card.sync.deletedAt === null && card.status === 'completed'
      ? {
          ...card,
          status: 'active',
          placement: 'slot',
          detachedPosition: undefined,
          updatedAt: now,
          sync: touchSync(card.sync, now)
        }
      : card
  )
});

export type CreateNodeInput = {
  id: string;
  cardId: string;
  text: string;
  x: number;
  y: number;
  now: string;
  colorStatus?: ColorStatus;
};

export const createNode = (state: NoteHelperState, input: CreateNodeInput): NoteHelperState => {
  const node: BoardNode = {
    id: input.id,
    cardId: input.cardId,
    text: input.text.trim(),
    x: input.x,
    y: input.y,
    colorStatus: input.colorStatus ?? 'default',
    createdAt: input.now,
    updatedAt: input.now,
    sync: syncMeta(input.now)
  };

  return { ...state, nodes: [...state.nodes, node] };
};

export type CreateStageCardBlockInput = {
  id: string;
  cardId: string;
  sceneElementId: string;
  title: string;
  x: number;
  y: number;
  now: string;
  note?: string;
  colorStatus?: ColorStatus;
};

export const createStageCardBlock = (
  state: NoteHelperState,
  input: CreateStageCardBlockInput
): NoteHelperState => {
  const stageBlock: StageCardBlock = {
    id: input.id,
    cardId: input.cardId,
    sceneElementId: input.sceneElementId,
    title: input.title.trim(),
    note: input.note?.trim() ?? '',
    x: input.x,
    y: input.y,
    colorStatus: input.colorStatus ?? 'active',
    createdAt: input.now,
    updatedAt: input.now,
    sync: syncMeta(input.now)
  };

  return {
    ...state,
    stageBlocks: [...stageBlocks(state), stageBlock]
  };
};

export const updateStageCardBlock = (
  state: NoteHelperState,
  stageBlockId: string,
  input: Partial<Pick<StageCardBlock, 'title' | 'note' | 'x' | 'y' | 'colorStatus'>> & { now: string }
): NoteHelperState => ({
  ...state,
  stageBlocks: stageBlocks(state).map((stageBlock) =>
    stageBlock.id === stageBlockId
      ? {
          ...stageBlock,
          ...input,
          title: input.title?.trim() ?? stageBlock.title,
          note: input.note?.trim() ?? stageBlock.note,
          updatedAt: input.now,
          sync: touchSync(stageBlock.sync, input.now)
        }
      : stageBlock
  )
});

export const deleteStageCardBlock = (
  state: NoteHelperState,
  stageBlockId: string,
  now: string
): NoteHelperState => ({
  ...state,
  stageBlocks: stageBlocks(state).filter((stageBlock) => stageBlock.id !== stageBlockId),
  cards: state.cards.map((card) =>
    card.currentStageBlockId === stageBlockId
      ? {
          ...card,
          currentStageBlockId: null,
          updatedAt: now,
          sync: touchSync(card.sync, now)
        }
      : card
  )
});

export const markCurrentStageBlock = (
  state: NoteHelperState,
  cardId: string,
  stageBlockId: string,
  now: string
): NoteHelperState => {
  const stageBlock = stageBlocks(state).find(
    (item) => item.id === stageBlockId && item.cardId === cardId && item.sync.deletedAt === null
  );
  if (!stageBlock) return state;
  return updateCard(state, cardId, {
    currentStageBlockId: stageBlockId,
    now
  });
};

export const saveBoardScene = (
  state: NoteHelperState,
  cardId: string,
  sceneJson: unknown,
  now: string
): NoteHelperState => {
  const existingScene = boardScenes(state).find((scene) => scene.cardId === cardId);
  const nextScene: BoardScene = existingScene
    ? {
        ...existingScene,
        sceneJson,
        updatedAt: now,
        sync: touchSync(existingScene.sync, now, null)
      }
    : {
        cardId,
        sceneJson,
        updatedAt: now,
        sync: syncMeta(now)
      };

  return {
    ...state,
    boardScenes: existingScene
      ? boardScenes(state).map((scene) => (scene.cardId === cardId ? nextScene : scene))
      : [...boardScenes(state), nextScene]
  };
};

export const restoreBoardSnapshot = (
  state: NoteHelperState,
  input: {
    cardId: string;
    stageBlocks: StageCardBlock[];
    currentStageBlockId: string | null;
    sceneJson: unknown;
    now: string;
  }
): NoteHelperState => {
  const existingScene = boardScenes(state).find((scene) => scene.cardId === input.cardId);
  const nextScene: BoardScene = existingScene
    ? {
        ...existingScene,
        sceneJson: input.sceneJson,
        updatedAt: input.now,
        sync: touchSync(existingScene.sync, input.now, null)
      }
    : {
        cardId: input.cardId,
        sceneJson: input.sceneJson,
        updatedAt: input.now,
        sync: syncMeta(input.now)
      };

  return {
    ...state,
    cards: state.cards.map((card) =>
      card.id === input.cardId
        ? {
            ...card,
            currentStageBlockId: input.currentStageBlockId,
            updatedAt: input.now,
            sync: touchSync(card.sync, input.now)
          }
        : card
    ),
    stageBlocks: [...stageBlocks(state).filter((stageBlock) => stageBlock.cardId !== input.cardId), ...input.stageBlocks],
    boardScenes: existingScene
      ? boardScenes(state).map((scene) => (scene.cardId === input.cardId ? nextScene : scene))
      : [...boardScenes(state), nextScene]
  };
};

export const updateNode = (
  state: NoteHelperState,
  nodeId: string,
  input: Partial<Pick<BoardNode, 'text' | 'x' | 'y' | 'colorStatus'>> & { now: string }
): NoteHelperState => ({
  ...state,
  nodes: state.nodes.map((node) =>
    node.id === nodeId
      ? {
          ...node,
          ...input,
          text: input.text?.trim() ?? node.text,
          updatedAt: input.now,
          sync: touchSync(node.sync, input.now)
        }
      : node
  )
});

export type CreateEdgeInput = {
  id: string;
  cardId: string;
  sourceNodeId: string;
  targetNodeId: string;
  label: string;
  now: string;
  colorStatus?: ColorStatus;
};

export const createEdge = (state: NoteHelperState, input: CreateEdgeInput): NoteHelperState => {
  const edge: BoardEdge = {
    id: input.id,
    cardId: input.cardId,
    sourceNodeId: input.sourceNodeId,
    targetNodeId: input.targetNodeId,
    label: input.label.trim(),
    colorStatus: input.colorStatus ?? 'default',
    createdAt: input.now,
    updatedAt: input.now,
    sync: syncMeta(input.now)
  };

  return { ...state, edges: [...state.edges, edge] };
};

export const updateEdge = (
  state: NoteHelperState,
  edgeId: string,
  input: Partial<Pick<BoardEdge, 'label' | 'colorStatus'>> & { now: string }
): NoteHelperState => ({
  ...state,
  edges: state.edges.map((edge) =>
    edge.id === edgeId
      ? {
          ...edge,
          ...input,
          label: input.label?.trim() ?? edge.label,
          updatedAt: input.now,
          sync: touchSync(edge.sync, input.now)
        }
      : edge
  )
});

export const deleteNode = (state: NoteHelperState, nodeId: string, now: string): NoteHelperState => {
  const deletedNode = state.nodes.find((node) => node.id === nodeId);
  const nextNodes = state.nodes.filter((node) => node.id !== nodeId);
  const nextEdges = state.edges.filter((edge) => edge.sourceNodeId !== nodeId && edge.targetNodeId !== nodeId);
  const nextCards = deletedNode
    ? state.cards.map((card) =>
        card.currentNodeId === nodeId
          ? {
              ...card,
              currentNodeId: null,
              updatedAt: now,
              sync: touchSync(card.sync, now)
            }
          : card
      )
    : state.cards;

  return {
    ...state,
    cards: nextCards,
    nodes: nextNodes,
    edges: nextEdges
  };
};

export const deleteEdge = (state: NoteHelperState, edgeId: string): NoteHelperState => ({
  ...state,
  edges: state.edges.filter((edge) => edge.id !== edgeId)
});

export const markCurrentNode = (
  state: NoteHelperState,
  cardId: string,
  nodeId: string,
  now: string
): NoteHelperState =>
  updateCard(state, cardId, {
    currentNodeId: nodeId,
    now
  });

export const moveCardToTrash = (state: NoteHelperState, cardId: string, now: string): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.id === cardId ? { ...card, updatedAt: now, sync: touchSync(card.sync, now, now) } : card
  ),
  nodes: state.nodes.map((node) =>
    node.cardId === cardId ? { ...node, updatedAt: now, sync: touchSync(node.sync, now, now) } : node
  ),
  edges: state.edges.map((edge) =>
    edge.cardId === cardId ? { ...edge, updatedAt: now, sync: touchSync(edge.sync, now, now) } : edge
  ),
  stageBlocks: stageBlocks(state).map((stageBlock) =>
    stageBlock.cardId === cardId ? { ...stageBlock, updatedAt: now, sync: touchSync(stageBlock.sync, now, now) } : stageBlock
  ),
  boardScenes: boardScenes(state).map((scene) =>
    scene.cardId === cardId ? { ...scene, updatedAt: now, sync: touchSync(scene.sync, now, now) } : scene
  )
});

export const restoreCard = (state: NoteHelperState, cardId: string, now: string): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.id === cardId ? { ...card, updatedAt: now, sync: touchSync(card.sync, now, null) } : card
  ),
  nodes: state.nodes.map((node) =>
    node.cardId === cardId ? { ...node, updatedAt: now, sync: touchSync(node.sync, now, null) } : node
  ),
  edges: state.edges.map((edge) =>
    edge.cardId === cardId ? { ...edge, updatedAt: now, sync: touchSync(edge.sync, now, null) } : edge
  ),
  stageBlocks: stageBlocks(state).map((stageBlock) =>
    stageBlock.cardId === cardId ? { ...stageBlock, updatedAt: now, sync: touchSync(stageBlock.sync, now, null) } : stageBlock
  ),
  boardScenes: boardScenes(state).map((scene) =>
    scene.cardId === cardId ? { ...scene, updatedAt: now, sync: touchSync(scene.sync, now, null) } : scene
  )
});

export const restoreAllTrashedCards = (state: NoteHelperState, now: string): NoteHelperState => ({
  ...state,
  cards: state.cards.map((card) =>
    card.sync.deletedAt ? { ...card, updatedAt: now, sync: touchSync(card.sync, now, null) } : card
  ),
  nodes: state.nodes.map((node) =>
    node.sync.deletedAt ? { ...node, updatedAt: now, sync: touchSync(node.sync, now, null) } : node
  ),
  edges: state.edges.map((edge) =>
    edge.sync.deletedAt ? { ...edge, updatedAt: now, sync: touchSync(edge.sync, now, null) } : edge
  ),
  stageBlocks: stageBlocks(state).map((stageBlock) =>
    stageBlock.sync.deletedAt ? { ...stageBlock, updatedAt: now, sync: touchSync(stageBlock.sync, now, null) } : stageBlock
  ),
  boardScenes: boardScenes(state).map((scene) =>
    scene.sync.deletedAt ? { ...scene, updatedAt: now, sync: touchSync(scene.sync, now, null) } : scene
  )
});

export const permanentlyDeleteTrashedCard = (state: NoteHelperState, cardId: string): NoteHelperState => ({
  ...state,
  cards: state.cards.filter((card) => card.id !== cardId || card.sync.deletedAt === null),
  nodes: state.nodes.filter((node) => node.cardId !== cardId),
  edges: state.edges.filter((edge) => edge.cardId !== cardId),
  stageBlocks: stageBlocks(state).filter((stageBlock) => stageBlock.cardId !== cardId),
  boardScenes: boardScenes(state).filter((scene) => scene.cardId !== cardId)
});

export const permanentlyDeleteAllTrashedCards = (state: NoteHelperState): NoteHelperState => {
  const removableCardIds = new Set(
    state.cards.filter((card) => card.sync.deletedAt !== null).map((card) => card.id)
  );

  return {
    ...state,
    cards: state.cards.filter((card) => !removableCardIds.has(card.id)),
    nodes: state.nodes.filter((node) => !removableCardIds.has(node.cardId)),
    edges: state.edges.filter((edge) => !removableCardIds.has(edge.cardId)),
    stageBlocks: stageBlocks(state).filter((stageBlock) => !removableCardIds.has(stageBlock.cardId)),
    boardScenes: boardScenes(state).filter((scene) => !removableCardIds.has(scene.cardId))
  };
};

export const permanentlyDeleteTrashedCards = (state: NoteHelperState, now: string): NoteHelperState => {
  const nowTime = new Date(now).getTime();
  const removableCardIds = new Set(
    state.cards
      .filter((card) => card.sync.deletedAt && nowTime - new Date(card.sync.deletedAt).getTime() >= retentionMs)
      .map((card) => card.id)
  );

  return {
    ...state,
    cards: state.cards.filter((card) => !removableCardIds.has(card.id)),
    nodes: state.nodes.filter((node) => !removableCardIds.has(node.cardId)),
    edges: state.edges.filter((edge) => !removableCardIds.has(edge.cardId)),
    stageBlocks: stageBlocks(state).filter((stageBlock) => !removableCardIds.has(stageBlock.cardId)),
    boardScenes: boardScenes(state).filter((scene) => !removableCardIds.has(scene.cardId))
  };
};
