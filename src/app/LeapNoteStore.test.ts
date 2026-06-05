import { describe, expect, test, vi } from 'vitest';
import { MAX_BOARD_SCENE_HISTORY_ITEMS } from '../domain/boardSceneHistoryLimits';
import type { LeapNoteState } from '../domain/types';
import {
  getSaveStateOptionsForSearch,
  readRevisionAfterPendingSave,
  shouldPollSharedRepository,
  shouldSkipSaveAfterNormalize
} from './LeapNoteStore';

const now = '2026-05-27T00:00:00.000Z';

const stateWithNestedDeleteSnapshotHistory = (): LeapNoteState => ({
  cards: [],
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
          {
            kind: 'delete',
            id: 'note_1',
            previousScene: {
              notes: [],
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
});

const stateWithOverlongBoardHistory = (): LeapNoteState => ({
  cards: [],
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
        history: Array.from({ length: MAX_BOARD_SCENE_HISTORY_ITEMS + 1 }, (_, index) => ({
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
});

describe('LeapNoteStore persistence normalization', () => {
  test('forces saving normalized legacy board history without comparing the bloated loaded state', () => {
    const loadedState = stateWithNestedDeleteSnapshotHistory();
    const normalizedState = {
      ...loadedState,
      boardScenes: [
        {
          ...loadedState.boardScenes![0],
          sceneJson: {
            ...(loadedState.boardScenes![0].sceneJson as Record<string, unknown>),
            history: []
          }
        }
      ]
    };
    const compareStates = vi.fn(() => {
      throw new Error('bloated state should not be stringified');
    });

    expect(shouldSkipSaveAfterNormalize(loadedState, normalizedState, compareStates)).toBe(false);
    expect(compareStates).not.toHaveBeenCalled();
  });

  test('forces saving overlong board history without comparing the loaded state', () => {
    const loadedState = stateWithOverlongBoardHistory();
    const normalizedState = {
      ...loadedState,
      boardScenes: [
        {
          ...loadedState.boardScenes![0],
          sceneJson: {
            ...(loadedState.boardScenes![0].sceneJson as Record<string, unknown>),
            history: (loadedState.boardScenes![0].sceneJson as { history: unknown[] }).history.slice(
              -MAX_BOARD_SCENE_HISTORY_ITEMS
            )
          }
        }
      ]
    };
    const compareStates = vi.fn(() => {
      throw new Error('overlong history should not be stringified');
    });

    expect(shouldSkipSaveAfterNormalize(loadedState, normalizedState, compareStates)).toBe(false);
    expect(compareStates).not.toHaveBeenCalled();
  });

  test('uses the normal state comparison when loaded board history is already clean', () => {
    const loadedState: LeapNoteState = { cards: [], nodes: [], edges: [], boardScenes: [], stageBlocks: [] };
    const compareStates = vi.fn(() => true);

    expect(shouldSkipSaveAfterNormalize(loadedState, loadedState, compareStates)).toBe(true);
    expect(compareStates).toHaveBeenCalledWith(loadedState, loadedState);
  });
});

describe('LeapNoteStore save scope routing', () => {
  test('routes console windows to console-scoped persistence', () => {
    expect(getSaveStateOptionsForSearch('?window=console')).toEqual({ scope: 'console' });
    expect(getSaveStateOptionsForSearch('')).toEqual({ scope: 'console' });
  });

  test('routes board windows to board-scoped persistence for the current card', () => {
    expect(getSaveStateOptionsForSearch('?window=board&cardId=card_1')).toEqual({
      scope: { kind: 'board', cardId: 'card_1' }
    });
  });

  test('routes detached card windows to single-card persistence', () => {
    expect(getSaveStateOptionsForSearch('?window=detached-card&cardId=card_1')).toEqual({
      scope: { kind: 'detached-card', cardId: 'card_1' }
    });
  });
});

describe('LeapNoteStore app-window refresh coordination', () => {
  test('does not poll shared repository revisions from board windows', () => {
    expect(shouldPollSharedRepository('?window=board&cardId=card_1')).toBe(false);
    expect(shouldPollSharedRepository('?window=console')).toBe(true);
    expect(shouldPollSharedRepository('?window=detached-card&cardId=card_1')).toBe(true);
    expect(shouldPollSharedRepository('')).toBe(true);
  });

  test('waits for the local save queue before reading the shared revision', async () => {
    let finishSave: (() => void) | undefined;
    const pendingSave = new Promise<void>((resolve) => {
      finishSave = resolve;
    });
    const getRevision = vi.fn(async () => 'rev-after-save');

    const revisionPromise = readRevisionAfterPendingSave(pendingSave, getRevision);

    await Promise.resolve();
    expect(getRevision).not.toHaveBeenCalled();

    finishSave?.();

    await expect(revisionPromise).resolves.toBe('rev-after-save');
    expect(getRevision).toHaveBeenCalledTimes(1);
  });
});
