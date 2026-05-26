import { describe, expect, test } from 'vitest';
import { createInitialState } from './defaults';
import { createCard, createStageCardBlock, saveBoardScene } from './mutations';
import { getTrackedStagePathText } from './selectors';

const now = '2026-05-20T00:00:00.000Z';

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
});
