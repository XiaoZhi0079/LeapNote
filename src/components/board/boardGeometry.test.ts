import { describe, expect, test } from 'vitest';
import type { StageCardBlock } from '../../domain/types';
import { findStageBlockAtPoint, pointDistanceToSegment, withStageConnections } from './boardGeometry';

const stage = (id: string, x: number, y: number): StageCardBlock => ({
  id,
  cardId: 'card_1',
  sceneElementId: `${id}_element`,
  title: id,
  note: '',
  x,
  y,
  colorStatus: 'active',
  createdAt: '2026-05-20T00:00:00.000Z',
  updatedAt: '2026-05-20T00:00:00.000Z',
  sync: {
    deviceId: null,
    revision: 1,
    updatedAt: '2026-05-20T00:00:00.000Z',
    deletedAt: null
  }
});

describe('boardGeometry', () => {
  test('finds stage cards using the existing rendered block bounds', () => {
    const stages = [stage('stage_1', 160, 160)];

    expect(findStageBlockAtPoint(stages, [190, 190])?.id).toBe('stage_1');
    expect(findStageBlockAtPoint(stages, [500, 500])).toBeUndefined();
  });

  test('adds source and target stage ids to connected arrows', () => {
    const stages = [stage('stage_1', 160, 160), stage('stage_2', 420, 210)];

    expect(
      withStageConnections(stages, {
        id: 'arrow_1',
        start: [190, 190],
        end: [450, 240],
        color: '#0f766e',
        width: 3,
        tracked: true
      })
    ).toEqual(
      expect.objectContaining({
        sourceStageBlockId: 'stage_1',
        targetStageBlockId: 'stage_2'
      })
    );
  });

  test('measures distance to a line segment', () => {
    expect(pointDistanceToSegment([5, 5], [0, 0], [10, 0])).toBe(5);
  });
});
