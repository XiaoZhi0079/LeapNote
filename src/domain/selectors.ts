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

const readTrackedSceneArrows = (sceneJson: unknown): TrackedSceneArrow[] => {
  if (!sceneJson || typeof sceneJson !== 'object') return [];
  const arrows = (sceneJson as { arrows?: unknown }).arrows;
  if (!Array.isArray(arrows)) return [];
  return arrows.filter((arrow): arrow is TrackedSceneArrow => Boolean(arrow) && typeof arrow === 'object');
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
  const stageBlocksById = new Map(getStageBlocksForCard(state, cardId).map((stageBlock) => [stageBlock.id, stageBlock]));
  const links = readTrackedSceneArrows(scene?.sceneJson)
    .filter((arrow) => arrow.tracked === true && arrow.sourceStageBlockId && arrow.targetStageBlockId)
    .map((arrow) => ({
      source: stageBlocksById.get(arrow.sourceStageBlockId ?? ''),
      target: stageBlocksById.get(arrow.targetStageBlockId ?? '')
    }))
    .filter((link): link is { source: StageCardBlock; target: StageCardBlock } => Boolean(link.source && link.target));

  if (links.length === 0) return '';

  const chains: string[][] = [];
  links.forEach((link) => {
    const sourceTitle = link.source.title || '未命名阶段';
    const targetTitle = link.target.title || '未命名阶段';
    const currentChain = chains[chains.length - 1];
    if (currentChain && currentChain[currentChain.length - 1] === sourceTitle) {
      currentChain.push(targetTitle);
      return;
    }
    chains.push([sourceTitle, targetTitle]);
  });

  return chains.map((chain) => chain.join(' → ')).join(' / ');
};
