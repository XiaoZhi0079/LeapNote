import { describe, expect, test } from 'vitest';
import type { StageCardBlock } from '../../domain/types';
import {
  findConnectableElementNearPoint,
  findStageBlockAtPoint,
  normalizeArrowSemantics,
  pointDistanceToSegment,
  resolveFloatingArrowEndpoints,
  withStageConnections
} from './boardGeometry';
import { freeformNoteHeight, freeformNoteWidth, stageBlockHeight, stageBlockWidth } from './boardElementMetrics';
import type { SceneNote } from './boardScene';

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

const note = (id: string, x: number, y: number): SceneNote => ({
  id,
  text: id,
  x,
  y
});

const stageLeft = (x: number, y: number) => [x, y + stageBlockHeight / 2];
const stageRight = (x: number, y: number) => [x + stageBlockWidth, y + stageBlockHeight / 2];
const stageBottom = (x: number, y: number) => [x + stageBlockWidth / 2, y + stageBlockHeight];
const noteLeft = (x: number, y: number) => [x, y + freeformNoteHeight / 2];
const noteTop = (x: number, y: number) => [x + freeformNoteWidth / 2, y];
const noteBottom = (x: number, y: number) => [x + freeformNoteWidth / 2, y + freeformNoteHeight];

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

  test('keeps stage-to-note refs in the stage connection compatibility wrapper', () => {
    const stages = [stage('stage_1', 160, 160)];

    expect(
      withStageConnections(stages, {
        id: 'arrow_1',
        start: [250, 235],
        end: [260, 360],
        color: '#0f766e',
        width: 3,
        tracked: true,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        targetRef: { kind: 'note', id: 'note_1', side: 'left' },
        sourceStageBlockId: 'stage_1',
        targetStageBlockId: 'stage_2'
      })
    ).toEqual(
      expect.objectContaining({
        tracked: false,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        targetRef: { kind: 'note', id: 'note_1', side: 'left' },
        sourceStageBlockId: undefined,
        targetStageBlockId: undefined
      })
    );
  });

  test('keeps note-to-stage refs in the stage connection compatibility wrapper', () => {
    const stages = [stage('stage_1', 160, 160)];

    expect(
      withStageConnections(stages, {
        id: 'arrow_1',
        start: [260, 360],
        end: [250, 235],
        color: '#0f766e',
        width: 3,
        tracked: true,
        sourceRef: { kind: 'note', id: 'note_1', side: 'left' },
        targetRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        sourceStageBlockId: 'stage_2',
        targetStageBlockId: 'stage_1'
      })
    ).toEqual(
      expect.objectContaining({
        tracked: false,
        sourceRef: { kind: 'note', id: 'note_1', side: 'left' },
        targetRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        sourceStageBlockId: undefined,
        targetStageBlockId: undefined
      })
    );
  });

  test('normalizes stage-to-stage arrows as tracked right-to-left workflow links', () => {
    const stages = [stage('stage_1', 160, 160), stage('stage_2', 440, 160)];

    expect(
      normalizeArrowSemantics(stages, [], {
        id: 'arrow_1',
        start: [250, 235],
        end: [430, 235],
        color: '#0f766e',
        width: 3,
        tracked: false,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'bottom' },
        targetRef: { kind: 'stage', id: 'stage_2', side: 'top' }
      })
    ).toEqual(
      expect.objectContaining({
        tracked: true,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        targetRef: { kind: 'stage', id: 'stage_2', side: 'left' },
        sourceStageBlockId: 'stage_1',
        targetStageBlockId: 'stage_2'
      })
    );
  });

  test('normalizes stage-to-note arrows as untracked annotation links from the stage bottom', () => {
    const stages = [stage('stage_1', 160, 160)];
    const notes = [note('note_1', 220, 360)];

    expect(
      normalizeArrowSemantics(stages, notes, {
        id: 'arrow_1',
        start: [250, 235],
        end: [260, 360],
        color: '#0f766e',
        width: 3,
        tracked: true,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        targetRef: { kind: 'note', id: 'note_1', side: 'left' },
        sourceStageBlockId: 'stage_1',
        targetStageBlockId: 'stage_2'
      })
    ).toEqual(
      expect.objectContaining({
        tracked: false,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'bottom' },
        targetRef: { kind: 'note', id: 'note_1', side: 'left' },
        sourceStageBlockId: undefined,
        targetStageBlockId: undefined
      })
    );
  });

  test('keeps an existing note side when normalizing stage-to-note annotation links', () => {
    const stages = [stage('stage_1', 160, 160)];
    const notes = [note('note_1', 220, 360)];

    expect(
      normalizeArrowSemantics(stages, notes, {
        id: 'arrow_1',
        start: [250, 235],
        end: [390, 412],
        color: '#0f766e',
        width: 3,
        tracked: false,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'bottom' },
        targetRef: { kind: 'note', id: 'note_1', side: 'right' }
      })
    ).toEqual(
      expect.objectContaining({
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'bottom' },
        targetRef: { kind: 'note', id: 'note_1', side: 'right' }
      })
    );
  });

  test('normalizes note-to-stage arrows as untracked annotation links into the stage bottom', () => {
    const stages = [stage('stage_1', 160, 160)];
    const notes = [note('note_1', 220, 360)];

    expect(
      normalizeArrowSemantics(stages, notes, {
        id: 'arrow_1',
        start: [260, 360],
        end: [250, 235],
        color: '#0f766e',
        width: 3,
        tracked: true,
        sourceRef: { kind: 'note', id: 'note_1', side: 'left' },
        targetRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        sourceStageBlockId: 'old_source',
        targetStageBlockId: 'stage_1'
      })
    ).toEqual(
      expect.objectContaining({
        tracked: false,
        sourceRef: { kind: 'note', id: 'note_1', side: 'left' },
        targetRef: { kind: 'stage', id: 'stage_1', side: 'bottom' },
        sourceStageBlockId: undefined,
        targetStageBlockId: undefined
      })
    );
  });

  test('keeps an existing note side when normalizing note-to-stage annotation links', () => {
    const stages = [stage('stage_1', 160, 160)];
    const notes = [note('note_1', 220, 360)];

    expect(
      normalizeArrowSemantics(stages, notes, {
        id: 'arrow_1',
        start: [390, 412],
        end: [250, 235],
        color: '#0f766e',
        width: 3,
        tracked: false,
        sourceRef: { kind: 'note', id: 'note_1', side: 'right' },
        targetRef: { kind: 'stage', id: 'stage_1', side: 'bottom' }
      })
    ).toEqual(
      expect.objectContaining({
        sourceRef: { kind: 'note', id: 'note_1', side: 'right' },
        targetRef: { kind: 'stage', id: 'stage_1', side: 'bottom' }
      })
    );
  });

  test('keeps stage-to-empty arrows untracked and previews the stage side from drag direction', () => {
    const stages = [stage('stage_1', 160, 160)];

    expect(
      normalizeArrowSemantics(stages, [], {
        id: 'arrow_1',
        start: [250, 235],
        end: [260, 420],
        color: '#0f766e',
        width: 3,
        tracked: true,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        sourceStageBlockId: 'stage_1',
        targetStageBlockId: 'stage_2'
      })
    ).toEqual(
      expect.objectContaining({
        tracked: false,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'bottom' },
        targetRef: undefined,
        sourceStageBlockId: undefined,
        targetStageBlockId: undefined
      })
    );
  });

  test('keeps empty-to-stage arrows untracked and previews the target stage side from drag direction', () => {
    const stages = [stage('stage_1', 160, 360)];

    expect(
      normalizeArrowSemantics(stages, [], {
        id: 'arrow_1',
        start: [260, 160],
        end: [260, 420],
        color: '#0f766e',
        width: 3,
        tracked: true,
        targetRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        sourceStageBlockId: 'stage_2',
        targetStageBlockId: 'stage_1'
      })
    ).toEqual(
      expect.objectContaining({
        tracked: false,
        sourceRef: undefined,
        targetRef: { kind: 'stage', id: 'stage_1', side: 'bottom' },
        sourceStageBlockId: undefined,
        targetStageBlockId: undefined
      })
    );
  });

  test('finds connectable elements inside cards and just outside their rendered bounds', () => {
    const stages = [stage('stage_1', 160, 160)];
    const notes: SceneNote[] = [{ id: 'note_1', text: 'risk', x: 440, y: 220 }];

    expect(findConnectableElementNearPoint(stages, notes, [200, 200])?.ref).toEqual({ kind: 'stage', id: 'stage_1', side: 'right' });
    expect(findConnectableElementNearPoint(stages, notes, [430, 260])?.ref).toEqual({ kind: 'note', id: 'note_1', side: 'left' });
    expect(findConnectableElementNearPoint(stages, notes, [20, 20])).toBeNull();
  });

  test('limits first stage elements to right-side connections', () => {
    const stages = [stage('stage_1', 160, 160), stage('stage_2', 440, 160)];

    expect(findConnectableElementNearPoint(stages, [], [150, 235])?.ref).toEqual({ kind: 'stage', id: 'stage_1', side: 'right' });
    expect(findConnectableElementNearPoint(stages, [], [430, 235])?.ref).toEqual({ kind: 'stage', id: 'stage_2', side: 'left' });
  });

  test('allows notes, including the first note, to connect from all four sides', () => {
    const notes: SceneNote[] = [{ id: 'note_1', text: 'first', x: 160, y: 380 }];

    expect(findConnectableElementNearPoint([], notes, [150, 430])?.ref).toEqual({ kind: 'note', id: 'note_1', side: 'left' });
    expect(findConnectableElementNearPoint([], notes, [340, 430])?.ref).toEqual({ kind: 'note', id: 'note_1', side: 'right' });
    expect(findConnectableElementNearPoint([], notes, [245, 370])?.ref).toEqual({ kind: 'note', id: 'note_1', side: 'top' });
    expect(findConnectableElementNearPoint([], notes, [245, 494])?.ref).toEqual({ kind: 'note', id: 'note_1', side: 'bottom' });
  });

  test('uses only horizontal connector sides even when the pointer is above or below an element', () => {
    const stages = [stage('stage_1', 160, 160), stage('stage_2', 440, 160)];

    expect(findConnectableElementNearPoint(stages, [], [545, 150])?.ref).toEqual({ kind: 'stage', id: 'stage_2', side: 'left' });
    expect(findConnectableElementNearPoint(stages, [], [545, 320])?.ref).toEqual({ kind: 'stage', id: 'stage_2', side: 'left' });
  });

  test('resolves floating arrow endpoints on the nearest sides of connected elements', () => {
    const stages = [stage('left', 160, 160), stage('right', 520, 200)];

    expect(
      resolveFloatingArrowEndpoints(stages, [], {
        id: 'arrow_1',
        start: [0, 0],
        end: [0, 0],
        color: '#0f766e',
        width: 3,
        tracked: true,
        sourceRef: { kind: 'stage', id: 'left', side: 'right' },
        targetRef: { kind: 'stage', id: 'right', side: 'left' }
      })
    ).toEqual({
      start: stageRight(160, 160),
      end: stageLeft(520, 200)
    });
  });

  test('keeps tracked stage arrows right-to-left after stage positions are visually reversed', () => {
    const stages = [stage('later_visual_left', 160, 160), stage('source_visual_right', 520, 200)];

    expect(
      resolveFloatingArrowEndpoints(stages, [], {
        id: 'arrow_1',
        start: [0, 0],
        end: [0, 0],
        color: '#0f766e',
        width: 3,
        tracked: true,
        sourceRef: { kind: 'stage', id: 'source_visual_right', side: 'right' },
        targetRef: { kind: 'stage', id: 'later_visual_left', side: 'left' },
        sourceStageBlockId: 'source_visual_right',
        targetStageBlockId: 'later_visual_left'
      })
    ).toEqual({
      start: stageRight(520, 200),
      end: stageLeft(160, 160)
    });
  });

  test('normalizes legacy vertical endpoint refs to horizontal connector points', () => {
    const stages = [stage('left', 160, 160), stage('right', 520, 200)];

    expect(
      resolveFloatingArrowEndpoints(stages, [], {
        id: 'arrow_1',
        start: [0, 0],
        end: [0, 0],
        color: '#0f766e',
        width: 3,
        tracked: true,
        sourceRef: { kind: 'stage', id: 'left', side: 'bottom' },
        targetRef: { kind: 'stage', id: 'right', side: 'top' }
      })
    ).toEqual({
      start: stageRight(160, 160),
      end: stageLeft(520, 200)
    });
  });

  test('resolves stage-to-note annotation endpoints from the stage bottom to the nearest note side', () => {
    const stages = [stage('stage_1', 160, 160)];
    const notes = [note('note_1', 220, 360)];

    expect(
      resolveFloatingArrowEndpoints(stages, notes, {
        id: 'arrow_1',
        start: [0, 0],
        end: [0, 0],
        color: '#0f766e',
        width: 3,
        tracked: false,
        sourceRef: { kind: 'stage', id: 'stage_1', side: 'right' },
        targetRef: { kind: 'note', id: 'note_1', side: 'left' }
      })
    ).toEqual({
      start: stageBottom(160, 160),
      end: noteLeft(220, 360)
    });
  });

  test('resolves note-to-stage annotation endpoints into the stage bottom', () => {
    const stages = [stage('stage_1', 160, 160)];
    const notes = [note('note_1', 220, 360)];

    expect(
      resolveFloatingArrowEndpoints(stages, notes, {
        id: 'arrow_1',
        start: [0, 0],
        end: [0, 0],
        color: '#0f766e',
        width: 3,
        tracked: false,
        sourceRef: { kind: 'note', id: 'note_1', side: 'left' },
        targetRef: { kind: 'stage', id: 'stage_1', side: 'right' }
      })
    ).toEqual({
      start: noteLeft(220, 360),
      end: stageBottom(160, 160)
    });
  });

  test('resolves vertical endpoint refs on notes to top and bottom connector points', () => {
    const notes: SceneNote[] = [
      { id: 'top_note', text: 'top', x: 440, y: 220 },
      { id: 'bottom_note', text: 'bottom', x: 440, y: 420 }
    ];

    expect(
      resolveFloatingArrowEndpoints([], notes, {
        id: 'arrow_1',
        start: [0, 0],
        end: [0, 0],
        color: '#0f766e',
        width: 3,
        tracked: false,
        sourceRef: { kind: 'note', id: 'top_note', side: 'bottom' },
        targetRef: { kind: 'note', id: 'bottom_note', side: 'top' }
      })
    ).toEqual({
      start: noteBottom(440, 220),
      end: noteTop(440, 420)
    });
  });

  test('measures distance to a line segment', () => {
    expect(pointDistanceToSegment([5, 5], [0, 0], [10, 0])).toBe(5);
  });
});
