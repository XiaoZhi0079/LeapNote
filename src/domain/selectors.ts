import type { BoardEdge, BoardNode, BoardScene, Card, NoteHelperState, StageCardBlock } from './types';

export const getCard = (state: NoteHelperState, cardId: string): Card | undefined =>
  state.cards.find((card) => card.id === cardId);

export const getActiveCards = (state: NoteHelperState): Card[] =>
  state.cards.filter((card) => card.sync.deletedAt === null && card.status !== 'completed');

export const getCompletedCards = (state: NoteHelperState): Card[] =>
  state.cards
    .filter((card) => card.sync.deletedAt === null && card.status === 'completed')
    .sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());

export const getTrashedCards = (state: NoteHelperState): Card[] =>
  state.cards.filter((card) => card.sync.deletedAt !== null);

export const getCardSortOrder = (card: Card, fallbackIndex: number): number =>
  typeof card.sortOrder === 'number' ? card.sortOrder : (fallbackIndex + 1) * 1000;

export const getSlotCardsInOrder = (state: NoteHelperState): Card[] =>
  state.cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => card.sync.deletedAt === null && card.status !== 'completed' && (card.placement ?? 'slot') === 'slot')
    .sort((left, right) => getCardSortOrder(left.card, left.index) - getCardSortOrder(right.card, right.index))
    .map(({ card }) => card);

export const getNodesForCard = (state: NoteHelperState, cardId: string): BoardNode[] =>
  state.nodes.filter((node) => node.cardId === cardId && node.sync.deletedAt === null);

export const getEdgesForCard = (state: NoteHelperState, cardId: string): BoardEdge[] =>
  state.edges.filter((edge) => edge.cardId === cardId && edge.sync.deletedAt === null);

export const getStageBlocksForCard = (state: NoteHelperState, cardId: string): StageCardBlock[] =>
  (state.stageBlocks ?? []).filter((stageBlock) => stageBlock.cardId === cardId && stageBlock.sync.deletedAt === null);

export const getBoardSceneForCard = (state: NoteHelperState, cardId: string): BoardScene | undefined =>
  (state.boardScenes ?? []).find((scene) => scene.cardId === cardId && scene.sync.deletedAt === null);

type TrackedSceneArrow = {
  tracked?: boolean;
  sourceStageBlockId?: string;
  targetStageBlockId?: string;
};

type StageLink = {
  sourceId: string;
  targetId: string;
};

export type TrackedStageFlowItem = {
  id: string;
  title: string;
  depth: number;
};

const readTrackedSceneArrows = (sceneJson: unknown): TrackedSceneArrow[] => {
  if (!sceneJson || typeof sceneJson !== 'object') return [];
  const arrows = (sceneJson as { arrows?: unknown }).arrows;
  if (!Array.isArray(arrows)) return [];
  return arrows.filter((arrow): arrow is TrackedSceneArrow => Boolean(arrow) && typeof arrow === 'object');
};

const buildTrackedStageLinks = (sceneJson: unknown, stageBlocks: StageCardBlock[]): StageLink[] => {
  const stageIds = new Set(stageBlocks.map((stageBlock) => stageBlock.id));
  const seenLinks = new Set<string>();

  return readTrackedSceneArrows(sceneJson).reduce<StageLink[]>((links, arrow) => {
    if (arrow.tracked !== true) return links;
    if (typeof arrow.sourceStageBlockId !== 'string' || typeof arrow.targetStageBlockId !== 'string') return links;
    if (arrow.sourceStageBlockId === arrow.targetStageBlockId) return links;
    if (!stageIds.has(arrow.sourceStageBlockId) || !stageIds.has(arrow.targetStageBlockId)) return links;

    const linkKey = `${arrow.sourceStageBlockId}->${arrow.targetStageBlockId}`;
    if (seenLinks.has(linkKey)) return links;
    seenLinks.add(linkKey);
    return [...links, { sourceId: arrow.sourceStageBlockId, targetId: arrow.targetStageBlockId }];
  }, []);
};

const buildTrackedStagePaths = (stageBlocks: StageCardBlock[], links: StageLink[]): string[][] => {
  const stageOrder = new Map(stageBlocks.map((stageBlock, index) => [stageBlock.id, index]));
  const linkedStageIds = new Set<string>();
  const incomingCountById = new Map<string, number>();
  const targetsBySourceId = new Map<string, string[]>();

  links.forEach((link) => {
    linkedStageIds.add(link.sourceId);
    linkedStageIds.add(link.targetId);
    incomingCountById.set(link.targetId, (incomingCountById.get(link.targetId) ?? 0) + 1);
    targetsBySourceId.set(link.sourceId, [...(targetsBySourceId.get(link.sourceId) ?? []), link.targetId]);
  });

  const sortStageIds = (stageIds: string[]) =>
    [...stageIds].sort((left, right) => (stageOrder.get(left) ?? Number.MAX_SAFE_INTEGER) - (stageOrder.get(right) ?? Number.MAX_SAFE_INTEGER));

  const startIds = sortStageIds([...linkedStageIds].filter((stageId) => (incomingCountById.get(stageId) ?? 0) === 0));
  const traversalStartIds = startIds.length > 0 ? startIds : sortStageIds([...linkedStageIds]);

  const expandPath = (stageId: string, path: string[]): string[][] => {
    const nextPath = [...path, stageId];
    const targetIds = sortStageIds(targetsBySourceId.get(stageId) ?? []).filter((targetId) => !nextPath.includes(targetId));
    if (targetIds.length === 0) return [nextPath];
    return targetIds.flatMap((targetId) => expandPath(targetId, nextPath));
  };

  return traversalStartIds.flatMap((stageId) => expandPath(stageId, []));
};

const buildDeduplicatedTrackedStageFlow = (
  stageBlocks: StageCardBlock[],
  links: StageLink[]
): Array<{ id: string; depth: number }> => {
  const stageOrder = new Map(stageBlocks.map((stageBlock, index) => [stageBlock.id, index]));
  const linkedStageIds = new Set<string>();
  const incomingIdsByTargetId = new Map<string, string[]>();
  const targetIdsBySourceId = new Map<string, string[]>();
  const incomingCountById = new Map<string, number>();

  links.forEach((link) => {
    linkedStageIds.add(link.sourceId);
    linkedStageIds.add(link.targetId);
    incomingCountById.set(link.targetId, (incomingCountById.get(link.targetId) ?? 0) + 1);
    incomingIdsByTargetId.set(link.targetId, [...(incomingIdsByTargetId.get(link.targetId) ?? []), link.sourceId]);
    targetIdsBySourceId.set(link.sourceId, [...(targetIdsBySourceId.get(link.sourceId) ?? []), link.targetId]);
  });

  const compareStageIds = (left: string, right: string) =>
    (stageOrder.get(left) ?? Number.MAX_SAFE_INTEGER) - (stageOrder.get(right) ?? Number.MAX_SAFE_INTEGER);

  const remainingIncomingCountById = new Map(incomingCountById);
  const readyStageIds = [...linkedStageIds].filter((stageId) => (incomingCountById.get(stageId) ?? 0) === 0).sort(compareStageIds);
  const visitedStageIds = new Set<string>();
  const depthById = new Map<string, number>();
  const items: Array<{ id: string; depth: number }> = [];

  const takeNextReadyStageId = () => {
    readyStageIds.sort(compareStageIds);
    return readyStageIds.shift();
  };

  let currentStageId = takeNextReadyStageId();
  while (currentStageId) {
    const activeStageId = currentStageId;
    if (!visitedStageIds.has(activeStageId)) {
      visitedStageIds.add(activeStageId);
      items.push({ id: activeStageId, depth: depthById.get(activeStageId) ?? 0 });

      const childIds = [...(targetIdsBySourceId.get(activeStageId) ?? [])].sort(compareStageIds);
      childIds.forEach((childId) => {
        const nextIncomingCount = (remainingIncomingCountById.get(childId) ?? 0) - 1;
        remainingIncomingCountById.set(childId, nextIncomingCount);

        const currentDepth = depthById.get(activeStageId) ?? 0;
        const childDepth =
          (incomingCountById.get(childId) ?? 0) > 1
            ? 0
            : childIds.length > 1
              ? currentDepth + 1
              : currentDepth;
        depthById.set(childId, Math.max(depthById.get(childId) ?? 0, childDepth));

        if (nextIncomingCount === 0 && !visitedStageIds.has(childId) && !readyStageIds.includes(childId)) {
          readyStageIds.push(childId);
        }
      });
    }

    currentStageId = takeNextReadyStageId();
  }

  const unvisitedStageIds = [...linkedStageIds].filter((stageId) => !visitedStageIds.has(stageId)).sort(compareStageIds);
  return [...items, ...unvisitedStageIds.map((stageId) => ({ id: stageId, depth: 0 }))];
};

export const getCurrentNode = (state: NoteHelperState, cardId: string): BoardNode | undefined => {
  const card = getCard(state, cardId);
  if (!card || !card.currentNodeId) return undefined;
  return state.nodes.find((node) => node.id === card.currentNodeId && node.sync.deletedAt === null);
};

export const getCurrentStageBlock = (state: NoteHelperState, cardId: string): StageCardBlock | undefined => {
  const card = getCard(state, cardId);
  if (!card?.currentStageBlockId) return undefined;
  return (state.stageBlocks ?? []).find(
    (stageBlock) =>
      stageBlock.id === card.currentStageBlockId &&
      stageBlock.cardId === cardId &&
      stageBlock.sync.deletedAt === null
  );
};

export const getCurrentStageText = (state: NoteHelperState, cardId: string): string => {
  const currentStageBlock = getCurrentStageBlock(state, cardId);
  if (currentStageBlock) return currentStageBlock.title || '未命名阶段';

  const nodes = getNodesForCard(state, cardId);
  const currentNode = getCurrentNode(state, cardId);
  if (currentNode) return currentNode.text;

  const firstStageBlock = getStageBlocksForCard(state, cardId)[0];
  if (firstStageBlock) return firstStageBlock.title || '未命名阶段';

  const firstNode = nodes[0];
  return firstNode?.text ?? '未设置当前阶段';
};

export const getTrackedStagePathText = (state: NoteHelperState, cardId: string): string => {
  const scene = getBoardSceneForCard(state, cardId);
  const stageBlocks = getStageBlocksForCard(state, cardId);
  const stageBlocksById = new Map(stageBlocks.map((stageBlock) => [stageBlock.id, stageBlock]));
  const links = buildTrackedStageLinks(scene?.sceneJson, stageBlocks);
  if (links.length === 0) return '';

  return buildTrackedStagePaths(stageBlocks, links)
    .map((path) =>
      path
        .map((stageId) => stageBlocksById.get(stageId)?.title || '未命名阶段')
        .join(' → ')
    )
    .join(' / ');
};

export const getTrackedStageFlowItems = (state: NoteHelperState, cardId: string): TrackedStageFlowItem[] => {
  const scene = getBoardSceneForCard(state, cardId);
  const stageBlocks = getStageBlocksForCard(state, cardId);
  const stageBlocksById = new Map(stageBlocks.map((stageBlock) => [stageBlock.id, stageBlock]));
  const links = buildTrackedStageLinks(scene?.sceneJson, stageBlocks);
  if (links.length === 0) return [];

  return buildDeduplicatedTrackedStageFlow(stageBlocks, links).map((item) => ({
    id: item.id,
    title: stageBlocksById.get(item.id)?.title || '未命名阶段',
    depth: item.depth
  }));
};
