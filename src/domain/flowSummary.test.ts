import { describe, expect, test } from 'vitest';
import { createInitialState } from './defaults';
import { createCard, createEdge, createNode, markCurrentNode } from './mutations';
import { summarizeFlow } from './flowSummary';

const now = '2026-05-13T12:00:00.000Z';

describe('summarizeFlow', () => {
  test('summarizes current progress from current node and total nodes', () => {
    let state = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    state = createNode(state, {
      id: 'node_1',
      cardId: 'card_1',
      text: '启动立项',
      x: 0,
      y: 0,
      colorStatus: 'done',
      now
    });
    state = createNode(state, {
      id: 'node_2',
      cardId: 'card_1',
      text: '核心功能开发',
      x: 100,
      y: 0,
      colorStatus: 'active',
      now
    });
    state = createNode(state, {
      id: 'node_3',
      cardId: 'card_1',
      text: '公测发布',
      x: 200,
      y: 0,
      now
    });
    state = createEdge(state, {
      id: 'edge_1',
      cardId: 'card_1',
      sourceNodeId: 'node_1',
      targetNodeId: 'node_2',
      label: '已完成',
      now
    });
    state = markCurrentNode(state, 'card_1', 'node_2', now);

    expect(summarizeFlow(state, 'card_1')).toBe(
      '当前进度 2/3。核心功能开发进行中，预计继续推进至公测发布。'
    );
  });

  test('handles cards without board nodes', () => {
    const state = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });

    expect(summarizeFlow(state, 'card_1')).toBe('还没有画板节点，先添加第一个事件节点。');
  });
});
