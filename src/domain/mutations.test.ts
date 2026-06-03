import { describe, expect, test } from 'vitest';
import { createInitialState } from './defaults';
import type { Card, CardPlacement, NoteHelperState } from './types';
import {
  createCard,
  createEdge,
  createNode,
  createStageCardBlock,
  deleteEdge,
  deleteNode,
  deleteStageCardBlock,
  dockCardAt,
  hasBoardSceneHistoryRequiringNormalization,
  markCurrentNode,
  markCurrentStageBlock,
  moveCardToTrash,
  hasNestedBoardSceneHistory,
  normalizeNoteHelperState,
  permanentlyDeleteAllTrashedCards,
  permanentlyDeleteTrashedCard,
  permanentlyDeleteTrashedCards,
  redetachCard,
  restoreAllTrashedCards,
  restoreCard,
  saveBoardScene,
  searchCards,
  completeCard,
  restoreCompletedCard,
  updateCard,
  detachCard,
  normalizeDetachedCardVisibility,
  updateDetachedCardPosition,
  updateEdge,
  updateStageCardBlock,
  updateNode
} from './mutations';
import { getActiveCards, getCompletedCards, getCurrentStageText, getSlotCardsInOrder } from './selectors';
import { MAX_BOARD_SCENE_HISTORY_ITEMS } from './boardSceneHistoryLimits';

const now = '2026-05-13T12:00:00.000Z';

const cardFixture = (
  id: string,
  goal: string,
  placement: CardPlacement = 'slot',
  sortOrder = 1000
): Card => ({
  id,
  title: goal,
  goal,
  status: 'active',
  colorStatus: 'active',
  placement,
  sortOrder,
  currentNodeId: null,
  createdAt: '2026-05-16T00:00:00.000Z',
  updatedAt: '2026-05-16T00:00:00.000Z',
  sync: {
    deviceId: null,
    revision: 1,
    updatedAt: '2026-05-16T00:00:00.000Z',
    deletedAt: null
  }
});

describe('domain mutations', () => {
  test('creates and searches cards by title or goal', () => {
    const state = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });

    expect(state.cards).toHaveLength(1);
    expect(searchCards(state, '上线')).toHaveLength(1);
    expect(searchCards(state, '公测')[0]?.id).toBe('card_1');
  });

  test('updates card metadata without losing sync metadata', () => {
    const state = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });

    const updated = updateCard(state, 'card_1', {
      title: '用户调研',
      goal: '完成 20 位用户深度访谈',
      status: 'paused',
      now: '2026-05-13T13:00:00.000Z'
    });

    expect(updated.cards[0]).toMatchObject({
      title: '用户调研',
      goal: '完成 20 位用户深度访谈',
      status: 'paused',
      updatedAt: '2026-05-13T13:00:00.000Z'
    });
    expect(updated.cards[0]?.sync.revision).toBe(2);
  });

  test('moves completed cards out of active slot and search lists without deleting them', () => {
    const first = createCard(createInitialState(), {
      id: 'card_1',
      title: '完成项',
      goal: '已经完成的目标',
      now
    });
    const second = createCard(first, {
      id: 'card_2',
      title: '进行项',
      goal: '仍在推进的目标',
      now
    });

    const completed = completeCard(second, 'card_1', '2026-05-21T09:00:00.000Z');

    expect(completed.cards[0]).toMatchObject({
      status: 'completed',
      updatedAt: '2026-05-21T09:00:00.000Z',
      sync: expect.objectContaining({
        deletedAt: null,
        revision: 2
      })
    });
    expect(getActiveCards(completed).map((card) => card.id)).toEqual(['card_2']);
    expect(getSlotCardsInOrder(completed).map((card) => card.id)).toEqual(['card_2']);
    expect(searchCards(completed, '完成项')).toHaveLength(0);
    expect(getCompletedCards(completed).map((card) => card.id)).toEqual(['card_1']);
  });

  test('restores completed cards back to active without touching deleted cards', () => {
    const first = createCard(createInitialState(), {
      id: 'card_1',
      title: '已完成',
      goal: '已完成',
      now
    });
    const second = createCard(first, {
      id: 'card_2',
      title: '回收站',
      goal: '回收站',
      now
    });
    const completed = completeCard(second, 'card_1', '2026-05-21T09:00:00.000Z');
    const trashed = moveCardToTrash(completed, 'card_2', '2026-05-21T09:05:00.000Z');

    const restored = restoreCompletedCard(trashed, 'card_1', '2026-05-21T09:10:00.000Z');
    const unchangedTrash = restoreCompletedCard(restored, 'card_2', '2026-05-21T09:15:00.000Z');

    expect(restored.cards.find((card) => card.id === 'card_1')).toMatchObject({
      status: 'active',
      sync: expect.objectContaining({ deletedAt: null })
    });
    expect(unchangedTrash.cards.find((card) => card.id === 'card_2')).toMatchObject({
      status: 'active',
      sync: expect.objectContaining({ deletedAt: '2026-05-21T09:05:00.000Z' })
    });
  });

  test('detaches cards from the slot list without deleting them', () => {
    const state = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });

    const detached = detachCard(state, 'card_1', '2026-05-13T13:00:00.000Z');

    expect(detached.cards[0]).toMatchObject({
      id: 'card_1',
      placement: 'detached',
      sync: expect.objectContaining({
        revision: 2
      })
    });
  });

  test('detaches cards without changing sort order', () => {
    const state = {
      cards: [cardFixture('card_1', 'A', 'slot', 4000)],
      nodes: [],
      edges: []
    };

    const detached = detachCard(state, 'card_1', '2026-05-16T13:00:00.000Z');

    expect(detached.cards[0]).toMatchObject({
      id: 'card_1',
      placement: 'detached',
      sortOrder: 4000
    });
  });

  test('stores detached card position when detaching from the slot list', () => {
    const state = {
      cards: [cardFixture('card_1', 'A', 'slot', 4000)],
      nodes: [],
      edges: []
    };

    const detached = detachCard(state, 'card_1', '2026-05-16T13:00:00.000Z', { x: 320, y: 180 });

    expect(detached.cards[0]).toMatchObject({
      id: 'card_1',
      placement: 'detached',
      detachedPosition: { x: 320, y: 180 },
      sortOrder: 4000
    });
  });

  test('creates cards with increasing sort order', () => {
    const first = createCard(
      { cards: [], nodes: [], edges: [] },
      {
        id: 'card_1',
        title: 'A',
        goal: 'A',
        now: '2026-05-16T10:00:00.000Z'
      }
    );
    const second = createCard(first, {
      id: 'card_2',
      title: 'B',
      goal: 'B',
      now: '2026-05-16T10:01:00.000Z'
    });

    expect(second.cards.map((card) => card.sortOrder)).toEqual([1000, 2000]);
  });

  test('docks a detached card at the requested slot index and persists order', () => {
    const state = {
      cards: [
        cardFixture('card_1', 'A', 'slot', 1000),
        cardFixture('card_2', 'B', 'slot', 2000),
        cardFixture('card_3', 'C', 'detached', 3000)
      ],
      nodes: [],
      edges: []
    };

    const docked = dockCardAt(state, 'card_3', 1, '2026-05-16T11:00:00.000Z');
    const target = docked.cards.find((card) => card.id === 'card_3');
    const following = docked.cards.find((card) => card.id === 'card_2');

    expect(docked.cards.map((card) => card.id)).toEqual(['card_1', 'card_3', 'card_2']);
    expect(target?.placement).toBe('slot');
    expect(target?.detachedPosition).toBeUndefined();
    expect(target?.sortOrder).toBeGreaterThan(1000);
    expect(target?.sortOrder).toBeLessThan(2000);
    expect(following).toMatchObject({
      sortOrder: 2000,
      updatedAt: '2026-05-16T00:00:00.000Z',
      sync: expect.objectContaining({
        revision: 1,
        updatedAt: '2026-05-16T00:00:00.000Z'
      })
    });
  });

  test('updates detached card position without changing its placement', () => {
    const state = {
      cards: [
        {
          ...cardFixture('card_1', 'A', 'detached', 1000),
          detachedPosition: { x: 100, y: 120 }
        }
      ],
      nodes: [],
      edges: []
    };

    const moved = updateDetachedCardPosition(state, 'card_1', { x: 460, y: 280 }, '2026-05-16T11:00:00.000Z');

    expect(moved.cards[0]).toMatchObject({
      id: 'card_1',
      placement: 'detached',
      detachedPosition: { x: 460, y: 280 }
    });
  });

  test('redetaches a card with its last visible detached position after a failed dock save', () => {
    const state = {
      cards: [cardFixture('card_1', 'A', 'slot', 1000)],
      nodes: [],
      edges: []
    };

    const restored = redetachCard(state, 'card_1', { x: 640, y: 360 }, '2026-05-16T11:05:00.000Z');

    expect(restored.cards[0]).toMatchObject({
      id: 'card_1',
      placement: 'detached',
      detachedPosition: { x: 640, y: 360 },
      updatedAt: '2026-05-16T11:05:00.000Z'
    });
  });

  test('recovers old detached cards without saved coordinates back to the slot list', () => {
    const state = {
      cards: [
        cardFixture('card_1', 'A', 'slot', 1000),
        cardFixture('card_2', 'B', 'detached', 2000),
        {
          ...cardFixture('card_3', 'C', 'detached', 3000),
          detachedPosition: { x: 300, y: 220 }
        }
      ],
      nodes: [],
      edges: []
    };

    const normalized = normalizeDetachedCardVisibility(state);

    expect(normalized.cards.find((card) => card.id === 'card_2')).toMatchObject({ placement: 'slot' });
    expect(normalized.cards.find((card) => card.id === 'card_3')).toMatchObject({ placement: 'detached' });
  });

  test('normalizes legacy states without freeform board fields', () => {
    const legacyState = {
      cards: [
        {
          ...cardFixture('card_1', 'A', 'slot', 1000),
          currentNodeId: 'node_1',
          currentStageBlockId: undefined
        }
      ],
      nodes: [
        {
          id: 'node_1',
          cardId: 'card_1',
          text: '旧阶段',
          x: 120,
          y: 80,
          colorStatus: 'active',
          createdAt: '2026-05-16T00:00:00.000Z',
          updatedAt: '2026-05-16T00:00:00.000Z',
          sync: {
            deviceId: null,
            revision: 1,
            updatedAt: '2026-05-16T00:00:00.000Z',
            deletedAt: null
          }
        }
      ],
      edges: []
    } as unknown as NoteHelperState;

    const normalized = normalizeNoteHelperState(legacyState);

    expect(normalized.boardScenes).toEqual([]);
    expect(normalized.stageBlocks).toEqual([]);
    expect(normalized.cards[0]?.currentStageBlockId).toBeNull();
    expect(getCurrentStageText(normalized, 'card_1')).toBe('旧阶段');
  });

  test('normalizes nested delete snapshot history from legacy board scenes', () => {
    const legacyState = {
      cards: [cardFixture('card_1', 'A', 'slot', 1000)],
      nodes: [],
      edges: [],
      stageBlocks: [],
      boardScenes: [
        {
          cardId: 'card_1',
          sceneJson: {
            notes: [],
            texts: [],
            strokes: [],
            arrows: [],
            pan: [0, 0],
            zoom: 1,
            history: [
              { kind: 'note', id: 'note_1' },
              {
                kind: 'delete',
                id: 'note_1',
                previousScene: {
                  notes: [{ id: 'note_1', text: '旧便签', x: 10, y: 20 }],
                  texts: [],
                  strokes: [],
                  arrows: [],
                  pan: [0, 0],
                  zoom: 1,
                  history: [{ kind: 'note', id: 'note_1' }]
                },
                previousStageBlocks: [],
                previousCurrentStageBlockId: null
              }
            ]
          },
          updatedAt: now,
          sync: {
            deviceId: null,
            revision: 1,
            updatedAt: now,
            deletedAt: null
          }
        }
      ]
    } as NoteHelperState;

    expect(hasNestedBoardSceneHistory(legacyState)).toBe(true);

    const normalized = normalizeNoteHelperState(legacyState);
    const sceneJson = normalized.boardScenes?.[0]?.sceneJson as {
      history?: Array<{ kind?: string; previousScene?: { history?: unknown[] } }>;
    };

    expect(sceneJson.history?.[1]?.previousScene?.history).toEqual([]);
    expect(hasNestedBoardSceneHistory(normalized)).toBe(false);
  });

  test('normalizes overlong board scene history from legacy board scenes', () => {
    const legacyState = {
      cards: [cardFixture('card_1', 'A', 'slot', 1000)],
      nodes: [],
      edges: [],
      stageBlocks: [],
      boardScenes: [
        {
          cardId: 'card_1',
          sceneJson: {
            notes: [],
            texts: [],
            strokes: [],
            arrows: [],
            pan: [0, 0],
            zoom: 1,
            history: Array.from({ length: MAX_BOARD_SCENE_HISTORY_ITEMS + 6 }, (_, index) => ({
              kind: 'note',
              id: `note_${index}`
            }))
          },
          updatedAt: now,
          sync: {
            deviceId: null,
            revision: 1,
            updatedAt: now,
            deletedAt: null
          }
        }
      ]
    } as NoteHelperState;

    expect(hasBoardSceneHistoryRequiringNormalization(legacyState)).toBe(true);

    const normalized = normalizeNoteHelperState(legacyState);
    const sceneJson = normalized.boardScenes?.[0]?.sceneJson as {
      history?: Array<{ kind?: string; id?: string }>;
    };

    expect(sceneJson.history).toHaveLength(MAX_BOARD_SCENE_HISTORY_ITEMS);
    expect(sceneJson.history?.[0]).toEqual({ kind: 'note', id: 'note_6' });
    expect(sceneJson.history?.at(-1)).toEqual({
      kind: 'note',
      id: `note_${MAX_BOARD_SCENE_HISTORY_ITEMS + 5}`
    });
    expect(hasBoardSceneHistoryRequiringNormalization(normalized)).toBe(false);
  });

  test('does not touch unaffected slot cards when docking another card', () => {
    const state = {
      cards: [
        cardFixture('card_1', 'A', 'slot', 1000),
        cardFixture('card_2', 'B', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    };

    const docked = dockCardAt(state, 'card_2', 1, '2026-05-16T11:30:00.000Z');
    const unaffected = docked.cards.find((card) => card.id === 'card_1');

    expect(unaffected).toMatchObject({
      sortOrder: 1000,
      updatedAt: '2026-05-16T00:00:00.000Z',
      sync: expect.objectContaining({
        revision: 1,
        updatedAt: '2026-05-16T00:00:00.000Z'
      })
    });
  });

  test('does not touch target slot card when docked at the same effective index', () => {
    const state = {
      cards: [
        cardFixture('card_1', 'A', 'slot', 1000),
        cardFixture('card_2', 'B', 'slot', 2000),
        cardFixture('card_3', 'C', 'slot', 3000)
      ],
      nodes: [],
      edges: []
    };

    const docked = dockCardAt(state, 'card_2', 1, '2026-05-16T11:45:00.000Z');
    const target = docked.cards.find((card) => card.id === 'card_2');

    expect(target).toMatchObject({
      placement: 'slot',
      sortOrder: 2000,
      updatedAt: '2026-05-16T00:00:00.000Z',
      sync: expect.objectContaining({
        revision: 1,
        updatedAt: '2026-05-16T00:00:00.000Z'
      })
    });
  });

  test('preserves sparse order on unaffected slot cards when appending a detached card', () => {
    const state = {
      cards: [
        cardFixture('card_1', 'A', 'slot', 1000),
        cardFixture('card_2', 'B', 'slot', 4000),
        cardFixture('card_3', 'C', 'detached', 9000)
      ],
      nodes: [],
      edges: []
    };

    const docked = dockCardAt(state, 'card_3', 2, '2026-05-16T11:47:00.000Z');
    const unaffected = docked.cards.find((card) => card.id === 'card_2');
    const target = docked.cards.find((card) => card.id === 'card_3');

    expect(unaffected).toMatchObject({
      sortOrder: 4000,
      updatedAt: '2026-05-16T00:00:00.000Z',
      sync: expect.objectContaining({
        revision: 1,
        updatedAt: '2026-05-16T00:00:00.000Z'
      })
    });
    expect(target).toMatchObject({
      placement: 'slot',
      sortOrder: 9000
    });
  });

  test('preserves sparse order on same-index slot dock', () => {
    const state = {
      cards: [
        cardFixture('card_1', 'A', 'slot', 1000),
        cardFixture('card_2', 'B', 'slot', 4000),
        cardFixture('card_3', 'C', 'slot', 9000)
      ],
      nodes: [],
      edges: []
    };

    const docked = dockCardAt(state, 'card_2', 1, '2026-05-16T11:48:00.000Z');
    const target = docked.cards.find((card) => card.id === 'card_2');

    expect(target).toMatchObject({
      placement: 'slot',
      sortOrder: 4000,
      updatedAt: '2026-05-16T00:00:00.000Z',
      sync: expect.objectContaining({
        revision: 1,
        updatedAt: '2026-05-16T00:00:00.000Z'
      })
    });
  });

  test('does not touch unaffected legacy implicit-slot cards when effective order is unchanged', () => {
    const state = {
      cards: [
        { ...cardFixture('card_1', 'A', 'slot', 1000), placement: undefined },
        cardFixture('card_2', 'B', 'detached', 2000)
      ],
      nodes: [],
      edges: []
    } as unknown as NoteHelperState;

    const docked = dockCardAt(state, 'card_2', 1, '2026-05-16T11:50:00.000Z');
    const legacy = docked.cards.find((card) => card.id === 'card_1');

    expect(legacy).toMatchObject({
      sortOrder: 1000,
      updatedAt: '2026-05-16T00:00:00.000Z',
      sync: expect.objectContaining({
        revision: 1,
        updatedAt: '2026-05-16T00:00:00.000Z'
      })
    });
    expect(legacy?.placement).toBeUndefined();
  });

  test('docks old cards without sortOrder using current array order', () => {
    const state = {
      cards: [
        { ...cardFixture('card_1', 'A', 'slot', 1000), sortOrder: undefined },
        { ...cardFixture('card_2', 'B', 'detached', 2000), sortOrder: undefined },
        { ...cardFixture('card_3', 'C', 'slot', 3000), sortOrder: undefined }
      ],
      nodes: [],
      edges: []
    } as unknown as NoteHelperState;

    const docked = dockCardAt(state, 'card_2', 1, '2026-05-16T12:00:00.000Z');

    expect(docked.cards.map((card) => [card.id, card.placement, card.sortOrder])).toEqual([
      ['card_1', 'slot', 1000],
      ['card_2', 'slot', 2000],
      ['card_3', 'slot', 3000]
    ]);
  });

  test('does not persist fallback sort order to unrelated detached or trashed cards', () => {
    const state = {
      cards: [
        cardFixture('card_1', 'A', 'slot', 1000),
        cardFixture('card_2', 'B', 'detached', 2000),
        { ...cardFixture('card_3', 'C', 'detached', 3000), sortOrder: undefined },
        {
          ...cardFixture('card_4', 'D', 'slot', 4000),
          sortOrder: undefined,
          sync: {
            deviceId: null,
            revision: 1,
            updatedAt: '2026-05-16T00:00:00.000Z',
            deletedAt: '2026-05-16T01:00:00.000Z'
          }
        }
      ],
      nodes: [],
      edges: []
    } as unknown as NoteHelperState;

    const docked = dockCardAt(state, 'card_2', 1, '2026-05-16T12:30:00.000Z');

    expect(docked.cards.find((card) => card.id === 'card_3')?.sortOrder).toBeUndefined();
    expect(docked.cards.find((card) => card.id === 'card_4')?.sortOrder).toBeUndefined();
  });

  test('creates nodes and edges, then marks current node on the card', () => {
    const withCard = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    const withFirstNode = createNode(withCard, {
      id: 'node_1',
      cardId: 'card_1',
      text: '启动立项',
      x: 120,
      y: 80,
      now
    });
    const withSecondNode = createNode(withFirstNode, {
      id: 'node_2',
      cardId: 'card_1',
      text: '用户调研',
      x: 260,
      y: 160,
      now
    });
    const withEdge = createEdge(withSecondNode, {
      id: 'edge_1',
      cardId: 'card_1',
      sourceNodeId: 'node_1',
      targetNodeId: 'node_2',
      label: '已通过',
      now
    });
    const current = markCurrentNode(withEdge, 'card_1', 'node_2', now);

    expect(current.nodes).toHaveLength(2);
    expect(current.edges[0]?.label).toBe('已通过');
    expect(current.cards[0]?.currentNodeId).toBe('node_2');
  });

  test('creates stage card blocks and marks one as current stage', () => {
    const state = createCard(createInitialState(), {
      id: 'card_1',
      title: '目标',
      goal: '目标',
      now
    });
    const withStage = createStageCardBlock(state, {
      id: 'stage_1',
      cardId: 'card_1',
      sceneElementId: 'element_1',
      title: '整理需求',
      x: 120,
      y: 160,
      now: '2026-05-20T00:01:00.000Z'
    });
    const current = markCurrentStageBlock(withStage, 'card_1', 'stage_1', '2026-05-20T00:02:00.000Z');

    expect((current.stageBlocks ?? [])[0]).toMatchObject({
      id: 'stage_1',
      title: '整理需求',
      note: '',
      colorStatus: 'active',
      x: 120,
      y: 160
    });
    expect(current.cards[0]?.currentStageBlockId).toBe('stage_1');
    expect(getCurrentStageText(current, 'card_1')).toBe('整理需求');
  });

  test('updates and deletes current stage card blocks', () => {
    const withCard = createCard(createInitialState(), {
      id: 'card_1',
      title: '目标',
      goal: '目标',
      now
    });
    const withStage = createStageCardBlock(withCard, {
      id: 'stage_1',
      cardId: 'card_1',
      sceneElementId: 'element_1',
      title: '整理需求',
      x: 120,
      y: 160,
      now
    });
    const current = markCurrentStageBlock(withStage, 'card_1', 'stage_1', now);
    const updated = updateStageCardBlock(current, 'stage_1', {
      title: '确认方案',
      note: '把白板方向定下来',
      colorStatus: 'active',
      x: 220,
      y: 260,
      now: '2026-05-20T00:03:00.000Z'
    });
    const deleted = deleteStageCardBlock(updated, 'stage_1', '2026-05-20T00:04:00.000Z');

    expect((updated.stageBlocks ?? [])[0]).toMatchObject({
      title: '确认方案',
      note: '把白板方向定下来',
      colorStatus: 'active',
      x: 220,
      y: 260
    });
    expect(deleted.stageBlocks).toHaveLength(0);
    expect(deleted.cards[0]?.currentStageBlockId).toBeNull();
    expect(getCurrentStageText(deleted, 'card_1')).toBe('未设置当前阶段');
  });

  test('saves board scene data for a card', () => {
    const withCard = createCard(createInitialState(), {
      id: 'card_1',
      title: '目标',
      goal: '目标',
      now
    });
    const scene = {
      elements: [{ id: 'draw_1', type: 'freedraw', points: [[0, 0], [20, 20]] }],
      appState: { zoom: 1.2 }
    };

    const saved = saveBoardScene(withCard, 'card_1', scene, '2026-05-20T00:05:00.000Z');

    expect(saved.boardScenes ?? []).toHaveLength(1);
    expect((saved.boardScenes ?? [])[0]).toMatchObject({
      cardId: 'card_1',
      sceneJson: scene,
      updatedAt: '2026-05-20T00:05:00.000Z'
    });
  });

  test('trashing and permanently deleting cards includes stage blocks and board scenes', () => {
    const withCard = createCard(createInitialState(), {
      id: 'card_1',
      title: '目标',
      goal: '目标',
      now
    });
    const withStage = createStageCardBlock(withCard, {
      id: 'stage_1',
      cardId: 'card_1',
      sceneElementId: 'element_1',
      title: '整理需求',
      x: 120,
      y: 160,
      now
    });
    const withScene = saveBoardScene(withStage, 'card_1', { elements: [] }, now);

    const trashed = moveCardToTrash(withScene, 'card_1', '2026-05-20T00:06:00.000Z');
    const purged = permanentlyDeleteTrashedCard(trashed, 'card_1');

    expect((trashed.stageBlocks ?? [])[0]?.sync.deletedAt).toBe('2026-05-20T00:06:00.000Z');
    expect((trashed.boardScenes ?? [])[0]?.sync.deletedAt).toBe('2026-05-20T00:06:00.000Z');
    expect(purged.cards).toHaveLength(0);
    expect(purged.stageBlocks).toHaveLength(0);
    expect(purged.boardScenes).toHaveLength(0);
  });

  test('trashes and restores cards with related board data', () => {
    const withCard = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    const withNode = createNode(withCard, {
      id: 'node_1',
      cardId: 'card_1',
      text: '启动立项',
      x: 120,
      y: 80,
      now
    });

    const trashed = moveCardToTrash(withNode, 'card_1', '2026-05-13T14:00:00.000Z');
    expect(trashed.cards[0]?.sync.deletedAt).toBe('2026-05-13T14:00:00.000Z');
    expect(trashed.nodes[0]?.sync.deletedAt).toBe('2026-05-13T14:00:00.000Z');

    const restored = restoreCard(trashed, 'card_1', '2026-05-13T15:00:00.000Z');
    expect(restored.cards[0]?.sync.deletedAt).toBeNull();
    expect(restored.nodes[0]?.sync.deletedAt).toBeNull();
  });

  test('permanently deletes trashed cards after retention date', () => {
    const state = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    const trashed = moveCardToTrash(state, 'card_1', '2026-04-01T00:00:00.000Z');
    const purged = permanentlyDeleteTrashedCards(trashed, '2026-05-13T00:00:00.000Z');

    expect(purged.cards).toHaveLength(0);
  });

  test('does not permanently delete trashed cards before retention date', () => {
    const state = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    const trashed = moveCardToTrash(state, 'card_1', '2026-05-01T00:00:00.000Z');
    const purged = permanentlyDeleteTrashedCards(trashed, '2026-05-13T00:00:00.000Z');

    expect(purged.cards).toHaveLength(1);
  });

  test('permanently deletes one trashed card with related board data', () => {
    const withCard = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    const withNode = createNode(withCard, {
      id: 'node_1',
      cardId: 'card_1',
      text: '启动立项',
      x: 120,
      y: 80,
      now
    });
    const withEdge = createEdge(withNode, {
      id: 'edge_1',
      cardId: 'card_1',
      sourceNodeId: 'node_1',
      targetNodeId: 'node_1',
      label: '自检',
      now
    });
    const trashed = moveCardToTrash(withEdge, 'card_1', '2026-05-13T14:00:00.000Z');
    const purged = permanentlyDeleteTrashedCard(trashed, 'card_1');

    expect(purged.cards).toHaveLength(0);
    expect(purged.nodes).toHaveLength(0);
    expect(purged.edges).toHaveLength(0);
  });

  test('restores all trashed cards and clears all trashed cards', () => {
    const first = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    const second = createCard(first, {
      id: 'card_2',
      title: '用户访谈',
      goal: '整理反馈',
      now
    });
    const trashedFirst = moveCardToTrash(second, 'card_1', '2026-05-13T14:00:00.000Z');
    const trashedBoth = moveCardToTrash(trashedFirst, 'card_2', '2026-05-13T14:30:00.000Z');

    const restored = restoreAllTrashedCards(trashedBoth, '2026-05-13T15:00:00.000Z');
    expect(restored.cards.every((card) => card.sync.deletedAt === null)).toBe(true);

    const cleared = permanentlyDeleteAllTrashedCards(trashedBoth);
    expect(cleared.cards).toHaveLength(0);
  });

  test('updates node and edge color status', () => {
    const withCard = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    const withNode = createNode(withCard, {
      id: 'node_1',
      cardId: 'card_1',
      text: '启动立项',
      x: 120,
      y: 80,
      now
    });
    const withEdge = createEdge(withNode, {
      id: 'edge_1',
      cardId: 'card_1',
      sourceNodeId: 'node_1',
      targetNodeId: 'node_1',
      label: '自检',
      now
    });

    const updatedNode = updateNode(withEdge, 'node_1', { colorStatus: 'blocked', now });
    const updatedEdge = updateEdge(updatedNode, 'edge_1', { colorStatus: 'done', now });

    expect(updatedEdge.nodes[0]?.colorStatus).toBe('blocked');
    expect(updatedEdge.edges[0]?.colorStatus).toBe('done');
  });

  test('deletes nodes and cascades connected edges', () => {
    const withCard = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    const withFirstNode = createNode(withCard, {
      id: 'node_1',
      cardId: 'card_1',
      text: '启动立项',
      x: 120,
      y: 80,
      now
    });
    const withSecondNode = createNode(withFirstNode, {
      id: 'node_2',
      cardId: 'card_1',
      text: '用户调研',
      x: 260,
      y: 160,
      now
    });
    const withEdge = createEdge(withSecondNode, {
      id: 'edge_1',
      cardId: 'card_1',
      sourceNodeId: 'node_1',
      targetNodeId: 'node_2',
      label: '已通过',
      now
    });

    const deleted = deleteNode(withEdge, 'node_1', now);

    expect(deleted.nodes).toHaveLength(1);
    expect(deleted.edges).toHaveLength(0);
  });

  test('deletes edges without deleting nodes', () => {
    const withCard = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品上线准备',
      goal: 'Q2 完成产品公测发布',
      now
    });
    const withFirstNode = createNode(withCard, {
      id: 'node_1',
      cardId: 'card_1',
      text: '启动立项',
      x: 120,
      y: 80,
      now
    });
    const withSecondNode = createNode(withFirstNode, {
      id: 'node_2',
      cardId: 'card_1',
      text: '用户调研',
      x: 260,
      y: 160,
      now
    });
    const withEdge = createEdge(withSecondNode, {
      id: 'edge_1',
      cardId: 'card_1',
      sourceNodeId: 'node_1',
      targetNodeId: 'node_2',
      label: '已通过',
      now
    });

    const deleted = deleteEdge(withEdge, 'edge_1');

    expect(deleted.nodes).toHaveLength(2);
    expect(deleted.edges).toHaveLength(0);
  });
});
