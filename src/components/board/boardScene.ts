import {
  limitHistoryItemsByBudget,
  MAX_BOARD_SCENE_HISTORY_BYTES,
  MAX_BOARD_SCENE_HISTORY_ITEMS
} from '../../domain/boardSceneHistoryLimits';
import type { StageCardBlock } from '../../domain/types';

export type BoardTool = 'select' | 'draw' | 'erase' | 'arrow' | 'note' | 'stage';

export type ScenePoint = [number, number];
export type ArrowEndpoint = 'start' | 'end';
export type SceneConnectorSide = 'left' | 'right' | 'top' | 'bottom';

export type SceneArrowEndpointRef = {
  kind: 'stage' | 'note';
  id: string;
  side: SceneConnectorSide;
};

export type SceneStroke = {
  id: string;
  points: ScenePoint[];
  color: string;
  width: number;
};

export type SceneArrow = {
  id: string;
  start: ScenePoint;
  end: ScenePoint;
  color: string;
  width: number;
  tracked: boolean;
  controlPoints?: ScenePoint[];
  bendPoint?: ScenePoint;
  sourceRef?: SceneArrowEndpointRef;
  targetRef?: SceneArrowEndpointRef;
  sourceStageBlockId?: string;
  targetStageBlockId?: string;
};

export type SceneNoteTextFormat = {
  start: number;
  end: number;
  fontFamily?: string;
  color?: string;
  fontSize?: number;
  bold?: boolean;
};

export type SceneNote = {
  id: string;
  text: string;
  x: number;
  y: number;
  formats?: SceneNoteTextFormat[];
};

export type SceneText = {
  id: string;
  text: string;
  x: number;
  y: number;
};

export type SceneHistoryItem =
  | { kind: 'stroke' | 'arrow' | 'note' | 'text' | 'stage'; id: string }
  | {
      kind: 'delete';
      id: string;
      previousScene: FreeformScene;
      previousStageBlocks: StageCardBlock[];
      previousCurrentStageBlockId: string | null;
    };

export type FreeformScene = {
  notes: SceneNote[];
  texts: SceneText[];
  strokes: SceneStroke[];
  arrows: SceneArrow[];
  history: SceneHistoryItem[];
  pan: ScenePoint;
  zoom: number;
};

export const MAX_SCENE_HISTORY_ITEMS = MAX_BOARD_SCENE_HISTORY_ITEMS;
export const MAX_SCENE_HISTORY_BYTES = MAX_BOARD_SCENE_HISTORY_BYTES;

export const emptyScene = (): FreeformScene => ({
  notes: [],
  texts: [],
  strokes: [],
  arrows: [],
  history: [],
  pan: [0, 0],
  zoom: 1
});

const emptySceneWithoutHistory = (): FreeformScene => ({
  ...emptyScene(),
  history: []
});

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object';

export const limitSceneHistory = (
  history: SceneHistoryItem[],
  options: { maxItems?: number; maxBytes?: number } = {}
): SceneHistoryItem[] => limitHistoryItemsByBudget(history, options);

const normalizeStroke = (stroke: Partial<SceneStroke>): SceneStroke | null => {
  if (!stroke.id || !Array.isArray(stroke.points)) return null;
  return {
    id: stroke.id,
    points: stroke.points,
    color: typeof stroke.color === 'string' ? stroke.color : '#0f766e',
    width: typeof stroke.width === 'number' ? stroke.width : 3
  };
};

const normalizeNoteFormat = (format: Partial<SceneNoteTextFormat>, textLength: number): SceneNoteTextFormat | null => {
  if (typeof format.start !== 'number' || typeof format.end !== 'number') return null;
  const start = Math.max(0, Math.min(textLength, Math.floor(format.start)));
  const end = Math.max(0, Math.min(textLength, Math.floor(format.end)));
  if (end <= start) return null;
  return {
    start,
    end,
    ...(typeof format.fontFamily === 'string' ? { fontFamily: format.fontFamily } : {}),
    ...(typeof format.color === 'string' ? { color: format.color } : {}),
    ...(typeof format.fontSize === 'number' ? { fontSize: format.fontSize } : {}),
    ...(typeof format.bold === 'boolean' ? { bold: format.bold } : {})
  };
};

const normalizeNote = (note: Partial<SceneNote>): SceneNote | null => {
  if (!note.id || typeof note.text !== 'string' || typeof note.x !== 'number' || typeof note.y !== 'number') return null;
  const id = note.id;
  const text = note.text;
  const x = note.x;
  const y = note.y;
  const formats = Array.isArray(note.formats)
    ? note.formats
        .map((format) => normalizeNoteFormat(format, text.length))
        .filter((format): format is SceneNoteTextFormat => Boolean(format))
    : undefined;
  return {
    id,
    text,
    x,
    y,
    ...(formats && formats.length > 0 ? { formats } : {})
  };
};

const normalizeSceneWithoutHistory = (sceneJson: unknown): FreeformScene => {
  if (!isRecord(sceneJson)) return emptySceneWithoutHistory();
  const scene = sceneJson as Partial<FreeformScene>;
  return {
    notes: Array.isArray(scene.notes)
      ? scene.notes.map((note) => normalizeNote(note)).filter((note): note is SceneNote => Boolean(note))
      : [],
    texts: Array.isArray(scene.texts) ? scene.texts : [],
    strokes: Array.isArray(scene.strokes)
      ? scene.strokes.map((stroke) => normalizeStroke(stroke)).filter((stroke): stroke is SceneStroke => Boolean(stroke))
      : [],
    arrows: Array.isArray(scene.arrows) ? scene.arrows : [],
    history: [],
    pan:
      Array.isArray(scene.pan) && typeof scene.pan[0] === 'number' && typeof scene.pan[1] === 'number'
        ? [scene.pan[0], scene.pan[1]]
        : [0, 0],
    zoom: typeof scene.zoom === 'number' ? scene.zoom : 1
  };
};

const normalizeHistoryItem = (item: unknown): SceneHistoryItem | null => {
  if (!isRecord(item) || typeof item.id !== 'string') return null;
  if (
    item.kind === 'stroke' ||
    item.kind === 'arrow' ||
    item.kind === 'note' ||
    item.kind === 'text' ||
    item.kind === 'stage'
  ) {
    return { kind: item.kind, id: item.id };
  }
  if (item.kind !== 'delete') return null;
  return {
    kind: 'delete',
    id: item.id,
    previousScene: normalizeSceneWithoutHistory(item.previousScene),
    previousStageBlocks: Array.isArray(item.previousStageBlocks)
      ? (item.previousStageBlocks as StageCardBlock[])
      : [],
    previousCurrentStageBlockId:
      typeof item.previousCurrentStageBlockId === 'string' ? item.previousCurrentStageBlockId : null
  };
};

export const withoutSceneHistory = (scene: FreeformScene): FreeformScene => ({
  ...scene,
  history: []
});

export const readScene = (sceneJson: unknown): FreeformScene => {
  if (!isRecord(sceneJson)) return emptyScene();
  const scene = sceneJson as Partial<FreeformScene>;
  const normalizedHistory = Array.isArray(scene.history)
    ? scene.history
        .slice(-MAX_SCENE_HISTORY_ITEMS)
        .map((item) => normalizeHistoryItem(item))
        .filter((item): item is SceneHistoryItem => Boolean(item))
    : [];
  return {
    notes: Array.isArray(scene.notes)
      ? scene.notes.map((note) => normalizeNote(note)).filter((note): note is SceneNote => Boolean(note))
      : [],
    texts: Array.isArray(scene.texts) ? scene.texts : [],
    strokes: Array.isArray(scene.strokes)
      ? scene.strokes.map((stroke) => normalizeStroke(stroke)).filter((stroke): stroke is SceneStroke => Boolean(stroke))
      : [],
    arrows: Array.isArray(scene.arrows) ? scene.arrows : [],
    history: limitSceneHistory(normalizedHistory),
    pan:
      Array.isArray(scene.pan) && typeof scene.pan[0] === 'number' && typeof scene.pan[1] === 'number'
        ? [scene.pan[0], scene.pan[1]]
        : [0, 0],
    zoom: typeof scene.zoom === 'number' ? scene.zoom : 1
  };
};
