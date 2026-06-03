import { describe, expect, test } from 'vitest';
import { createInitialState } from './defaults';
import { createCard, createStageCardBlock, saveBoardScene } from './mutations';
import { getTrackedStageFlowItems, getTrackedStagePathText } from './selectors';

const now = '2026-05-20T00:00:00.000Z';

const createStateWithStages = (titles: string[]) => {
  let state = createCard(createInitialState(), {
    id: 'card_1',
    title: '产品发布',
    goal: '完成公测发布',
    now
  });

  titles.forEach((title, index) => {
    state = createStageCardBlock(state, {
      id: `stage_${index + 1}`,
      cardId: 'card_1',
      sceneElementId: `scene_stage_${index + 1}`,
      title,
      x: 160 + index * 260,
      y: 160,
      now
    });
  });

  return state;
};

const trackedArrow = (id: string, sourceStageBlockId: string, targetStageBlockId: string) => ({
  id,
  start: [0, 0],
  end: [0, 0],
  color: '#38bdf8',
  width: 2,
  tracked: true,
  sourceStageBlockId,
  targetStageBlockId
});

describe('selectors', () => {
  test('ignores untracked scene arrows with stale stage ids when building the tracked stage path', () => {
    let state = createCard(createInitialState(), {
      id: 'card_1',
      title: '产品发布',
      goal: '完成公测发布',
      now
    });
    state = createStageCardBlock(state, {
      id: 'stage_1',
      cardId: 'card_1',
      sceneElementId: 'scene_stage_1',
      title: '起点',
      x: 160,
      y: 160,
      now
    });
    state = createStageCardBlock(state, {
      id: 'stage_2',
      cardId: 'card_1',
      sceneElementId: 'scene_stage_2',
      title: '终点',
      x: 420,
      y: 210,
      now
    });
    state = saveBoardScene(
      state,
      'card_1',
      {
        notes: [],
        texts: [],
        strokes: [],
        arrows: [
          {
            id: 'arrow_stale',
            start: [265, 235],
            end: [525, 285],
            color: '#38bdf8',
            width: 2,
            tracked: false,
            sourceStageBlockId: 'stage_1',
            targetStageBlockId: 'stage_2'
          }
        ],
        history: [],
        pan: [0, 0],
        zoom: 1
      },
      now
    );

    expect(getTrackedStagePathText(state, 'card_1')).toBe('');
  });

  test('builds the tracked stage path from graph order instead of arrow creation order', () => {
    let state = createStateWithStages(['起点', '开发', '验收']);
    state = saveBoardScene(
      state,
      'card_1',
      {
        notes: [],
        texts: [],
        strokes: [],
        arrows: [trackedArrow('arrow_2', 'stage_2', 'stage_3'), trackedArrow('arrow_1', 'stage_1', 'stage_2')],
        history: [],
        pan: [0, 0],
        zoom: 1
      },
      now
    );

    expect(getTrackedStagePathText(state, 'card_1')).toBe('起点 → 开发 → 验收');
  });

  test('renders tracked branch paths from the shared source stage', () => {
    let state = createStateWithStages(['需求', '前端', '后端']);
    state = saveBoardScene(
      state,
      'card_1',
      {
        notes: [],
        texts: [],
        strokes: [],
        arrows: [trackedArrow('arrow_backend', 'stage_1', 'stage_3'), trackedArrow('arrow_frontend', 'stage_1', 'stage_2')],
        history: [],
        pan: [0, 0],
        zoom: 1
      },
      now
    );

    expect(getTrackedStagePathText(state, 'card_1')).toBe('需求 → 前端 / 需求 → 后端');
  });

  test('builds a deduplicated tracked stage flow for merged branches', () => {
    let state = createStateWithStages(['A', 'B', 'C', 'D', 'E']);
    state = saveBoardScene(
      state,
      'card_1',
      {
        notes: [],
        texts: [],
        strokes: [],
        arrows: [
          trackedArrow('arrow_b_d', 'stage_2', 'stage_4'),
          trackedArrow('arrow_a_c', 'stage_1', 'stage_3'),
          trackedArrow('arrow_d_e', 'stage_4', 'stage_5'),
          trackedArrow('arrow_a_b', 'stage_1', 'stage_2'),
          trackedArrow('arrow_c_d', 'stage_3', 'stage_4')
        ],
        history: [],
        pan: [0, 0],
        zoom: 1
      },
      now
    );

    expect(getTrackedStagePathText(state, 'card_1')).toBe('A → B → D → E / A → C → D → E');
    expect(getTrackedStageFlowItems(state, 'card_1')).toEqual([
      { id: 'stage_1', title: 'A', depth: 0 },
      { id: 'stage_2', title: 'B', depth: 1 },
      { id: 'stage_3', title: 'C', depth: 1 },
      { id: 'stage_4', title: 'D', depth: 0 },
      { id: 'stage_5', title: 'E', depth: 0 }
    ]);
  });
});
