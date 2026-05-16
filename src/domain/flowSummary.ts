import { getCard, getEdgesForCard, getNodesForCard } from './selectors';
import type { NoteHelperState } from './types';

export const summarizeFlow = (state: NoteHelperState, cardId: string): string => {
  const card = getCard(state, cardId);
  if (!card) return '未找到卡片。';

  const nodes = getNodesForCard(state, cardId);
  if (nodes.length === 0) return '还没有画板节点，先添加第一个事件节点。';

  const currentIndex = nodes.findIndex((node) => node.id === card.currentNodeId);
  const currentNode = currentIndex >= 0 ? nodes[currentIndex] : nodes[0];
  const progressIndex = currentIndex >= 0 ? currentIndex + 1 : 1;
  const blocked = nodes.find((node) => node.colorStatus === 'blocked');
  if (blocked) return `当前进度 ${progressIndex}/${nodes.length}。${blocked.text}存在阻塞，建议先处理风险。`;

  if (card.status === 'completed') {
    return `当前进度 ${nodes.length}/${nodes.length}。${card.title}已完成。`;
  }

  if (card.status === 'paused') {
    return `当前进度 ${progressIndex}/${nodes.length}。${currentNode.text}已暂停，等待恢复推进。`;
  }

  const outgoing = getEdgesForCard(state, cardId).find((edge) => edge.sourceNodeId === currentNode.id);
  const nextNode = outgoing ? nodes.find((node) => node.id === outgoing.targetNodeId) : nodes[progressIndex];
  const suffix = nextNode ? `，预计继续推进至${nextNode.text}` : '，已接近完成';

  return `当前进度 ${progressIndex}/${nodes.length}。${currentNode.text}进行中${suffix}。`;
};
