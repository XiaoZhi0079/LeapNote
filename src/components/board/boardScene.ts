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

export type SceneNote = {
  id: string;
  text: string;
  x: number;
  y: number;
};

export type SceneText = {
  id: string;
  text: string;
  x: number;
  y: number;
};

export type SceneHistoryItem =
  | { kind: 'stroke' | 'arrow' | 'note' | 'text'; id: string }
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

export const emptyScene = (): FreeformScene => ({
  notes: [],
  texts: [],
  strokes: [],
  arrows: [],
  history: [],
  pan: [0, 0],
  zoom: 1
});

const normalizeStroke = (stroke: Partial<SceneStroke>): SceneStroke | null => {
  if (!stroke.id || !Array.isArray(stroke.points)) return null;
  return {
    id: stroke.id,
    points: stroke.points,
    color: typeof stroke.color === 'string' ? stroke.color : '#0f766e',
    width: typeof stroke.width === 'number' ? stroke.width : 3
  };
};

export const readScene = (sceneJson: unknown): FreeformScene => {
  if (!sceneJson || typeof sceneJson !== 'object') return emptyScene();
  const scene = sceneJson as Partial<FreeformScene>;
  return {
    notes: Array.isArray(scene.notes) ? scene.notes : [],
    texts: Array.isArray(scene.texts) ? scene.texts : [],
    strokes: Array.isArray(scene.strokes)
      ? scene.strokes.map((stroke) => normalizeStroke(stroke)).filter((stroke): stroke is SceneStroke => Boolean(stroke))
      : [],
    arrows: Array.isArray(scene.arrows) ? scene.arrows : [],
    history: Array.isArray(scene.history) ? scene.history : [],
    pan:
      Array.isArray(scene.pan) && typeof scene.pan[0] === 'number' && typeof scene.pan[1] === 'number'
        ? [scene.pan[0], scene.pan[1]]
        : [0, 0],
    zoom: typeof scene.zoom === 'number' ? scene.zoom : 1
  };
};
