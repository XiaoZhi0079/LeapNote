import { describe, expect, test } from 'vitest';
import { limitSceneHistory, MAX_SCENE_HISTORY_ITEMS, readScene } from './boardScene';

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

  test('normalizes note text formats while keeping legacy notes readable', () => {
    const scene = readScene({
      notes: [
        {
          id: 'note_1',
          text: '风险提示',
          x: 12,
          y: 24,
          formats: [
            {
              start: 0,
              end: 2,
              fontFamily: '"Comic Sans MS", "Segoe Print", cursive',
              color: '#b94a48',
              fontSize: 16,
              bold: true
            },
            { start: 3, end: 3, color: '#bad' }
          ]
        }
      ]
    });

    expect(scene.notes[0]).toEqual({
      id: 'note_1',
      text: '风险提示',
      x: 12,
      y: 24,
      formats: [
        {
          start: 0,
          end: 2,
          fontFamily: '"Comic Sans MS", "Segoe Print", cursive',
          color: '#b94a48',
          fontSize: 16,
          bold: true
        }
      ]
    });
  });

  test('removes nested history from delete snapshots to prevent persisted scene growth', () => {
    const scene = readScene({
      notes: [{ id: 'note_1', text: '想法', x: 10, y: 20 }],
      texts: [],
      strokes: [],
      arrows: [],
      history: [
        { kind: 'note', id: 'note_1' },
        {
          kind: 'delete',
          id: 'note_1',
          previousScene: {
            notes: [{ id: 'note_1', text: '想法', x: 10, y: 20 }],
            texts: [],
            strokes: [],
            arrows: [],
            history: [
              {
                kind: 'delete',
                id: 'older_note',
                previousScene: {
                  notes: [{ id: 'older_note', text: '旧想法', x: 1, y: 2 }],
                  texts: [],
                  strokes: [],
                  arrows: [],
                  history: [{ kind: 'note', id: 'older_note' }],
                  pan: [0, 0],
                  zoom: 1
                },
                previousStageBlocks: [],
                previousCurrentStageBlockId: null
              }
            ],
            pan: [12, 24],
            zoom: 1
          },
          previousStageBlocks: [],
          previousCurrentStageBlockId: null
        }
      ],
      pan: [12, 24],
      zoom: 1
    });

    const deleteHistory = scene.history[1];

    expect(deleteHistory).toMatchObject({ kind: 'delete', id: 'note_1' });
    if (deleteHistory.kind !== 'delete') throw new Error('delete history item missing');
    expect(deleteHistory.previousScene.notes).toEqual([{ id: 'note_1', text: '想法', x: 10, y: 20 }]);
    expect(deleteHistory.previousScene.history).toEqual([]);
  });

  test('keeps only the latest scene history items by default', () => {
    const scene = readScene({
      history: Array.from({ length: MAX_SCENE_HISTORY_ITEMS + 5 }, (_, index) => ({
        kind: 'note',
        id: `note_${index}`
      }))
    });

    expect(scene.history).toHaveLength(MAX_SCENE_HISTORY_ITEMS);
    expect(scene.history[0]).toEqual({ kind: 'note', id: 'note_5' });
    expect(scene.history.at(-1)).toEqual({ kind: 'note', id: `note_${MAX_SCENE_HISTORY_ITEMS + 4}` });
  });

  test('trims oldest scene history items when the serialized history exceeds the byte budget', () => {
    const history = Array.from({ length: 6 }, (_, index) => ({
      kind: 'delete' as const,
      id: `note_${index}`,
      previousScene: {
        notes: [{ id: `note_${index}`, text: 'x'.repeat(60), x: index, y: index }],
        texts: [],
        strokes: [],
        arrows: [],
        history: [],
        pan: [0, 0] as [number, number],
        zoom: 1
      },
      previousStageBlocks: [],
      previousCurrentStageBlockId: null
    }));

    const limited = limitSceneHistory(history, { maxItems: 6, maxBytes: 620 });

    expect(limited.length).toBeLessThan(history.length);
    expect(JSON.stringify(limited).length).toBeLessThanOrEqual(620);
    expect(limited.at(-1)?.id).toBe('note_5');
  });

  test('can disable scene history retention with a zero item limit', () => {
    const history = [{ kind: 'note' as const, id: 'note_1' }];

    expect(limitSceneHistory(history, { maxItems: 0 })).toEqual([]);
  });
});
