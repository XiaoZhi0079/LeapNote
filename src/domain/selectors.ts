import type { BoardEdge, BoardNode, Card, NoteHelperState } from './types';

export const getCard = (state: NoteHelperState, cardId: string): Card | undefined =>
  state.cards.find((card) => card.id === cardId);

export const getActiveCards = (state: NoteHelperState): Card[] =>
  state.cards.filter((card) => card.sync.deletedAt === null);

export const getTrashedCards = (state: NoteHelperState): Card[] =>
  state.cards.filter((card) => card.sync.deletedAt !== null);

export const getCardSortOrder = (card: Card, fallbackIndex: number): number =>
  typeof card.sortOrder === 'number' ? card.sortOrder : (fallbackIndex + 1) * 1000;

export const getSlotCardsInOrder = (state: NoteHelperState): Card[] =>
  state.cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => card.sync.deletedAt === null && (card.placement ?? 'slot') === 'slot')
    .sort((left, right) => getCardSortOrder(left.card, left.index) - getCardSortOrder(right.card, right.index))
    .map(({ card }) => card);

export const getNodesForCard = (state: NoteHelperState, cardId: string): BoardNode[] =>
  state.nodes.filter((node) => node.cardId === cardId && node.sync.deletedAt === null);

export const getEdgesForCard = (state: NoteHelperState, cardId: string): BoardEdge[] =>
  state.edges.filter((edge) => edge.cardId === cardId && edge.sync.deletedAt === null);

export const getCurrentNode = (state: NoteHelperState, cardId: string): BoardNode | undefined => {
  const card = getCard(state, cardId);
  if (!card || !card.currentNodeId) return undefined;
  return state.nodes.find((node) => node.id === card.currentNodeId && node.sync.deletedAt === null);
};

export const getCurrentStageText = (state: NoteHelperState, cardId: string): string => {
  const nodes = getNodesForCard(state, cardId);
  const currentNode = getCurrentNode(state, cardId) ?? nodes[0];
  return currentNode?.text ?? '还没有当前阶段';
};
