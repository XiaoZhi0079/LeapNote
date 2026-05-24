import { describe, expect, test } from 'vitest';
import { readScene } from './boardScene';

describe('boardScene', () => {
  test('normalizes missing scene data to an empty freeform scene', () => {
    expect(readScene(null)).toEqual({
      notes: [],
      texts: [],
      strokes: [],
      arrows: [],
      history: [],
      pan: [0, 0],
      zoom: 1
    });
  });

  test('keeps valid strokes and fills missing stroke display fields', () => {
    const scene = readScene({
      strokes: [
        { id: 'stroke_1', points: [[1, 2], [3, 4]] },
        { id: '', points: [[5, 6]] },
        { id: 'stroke_2', points: 'bad' }
      ]
    });

    expect(scene.strokes).toEqual([
      {
        id: 'stroke_1',
        points: [[1, 2], [3, 4]],
        color: '#0f766e',
        width: 3
      }
    ]);
  });
});
