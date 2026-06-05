import { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine } from 'lucide-react';
import { createId } from '../../domain/ids';
import {
  getBoardSceneForCard,
  getCurrentStageText,
  getStageBlocksForCard
} from '../../domain/selectors';
import { useLeapNoteStore } from '../../app/LeapNoteStore';
import { showCurrentWindow } from '../../app/windowBridge';
import { WindowShell } from '../shared/WindowShell';
import {
  getConnectableElementRefAtPoint,
  findConnectableElementNearPoint,
  normalizeArrowSemantics,
  resolveFloatingArrowEndpoints,
  splitStrokeAtPoint
} from './boardGeometry';
import {
  limitSceneHistory,
  readScene,
  withoutSceneHistory,
  type ArrowEndpoint,
  type BoardTool,
  type FreeformScene,
  type SceneArrow,
  type SceneArrowEndpointRef,
  type SceneHistoryItem,
  type SceneNote,
  type SceneNoteTextFormat,
  type ScenePoint,
  type SceneStroke
} from './boardScene';
import { BoardToolbar } from './BoardToolbar';
import { FreeformNote } from './FreeformNote';
import { StageCardBlockView } from './StageCardBlockView';
import { freeformNoteHeight, freeformNoteWidth, stageBlockHeight, stageBlockWidth } from './boardElementMetrics';

const virtualCanvasMin = -100000;
const virtualCanvasSize = 200000;
const gridBaseSize = 28;
const connectorColor = '#7aa7b2';
const flowConnectorColor = '#5e9ab0';
const annotationConnectorColor = '#b5a879';
const connectorWidth = 1.6;
const connectorGap = 10;
const connectorAnchorRadius = 3.5;
const minimapMinWorldWidth = 900;
const minimapMinWorldHeight = 520;
const stagePlacementGap = 36;
const stagePlacementStepX = stageBlockWidth + stagePlacementGap;
const stagePlacementStepY = stageBlockHeight + 28;
const penColors = [
  { label: '青色', value: '#0f766e' },
  { label: '红色', value: '#ef4444' },
  { label: '蓝色', value: '#2563eb' },
  { label: '黄色', value: '#f59e0b' },
  { label: '黑色', value: '#111827' }
];

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
type BoardElementSelection = { kind: 'arrow' | 'stage' | 'note'; id: string };
type ArrowPreviewRelation = 'free' | 'flow' | 'annotation';
type SceneBounds = { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
type EraseDraft = { strokes: SceneStroke[]; changed: boolean };

const isInteractiveTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(
    target.closest(
      'button, input, textarea, select, .stage-card-block, .freeform-note, .freeform-arrow-hit-target'
    )
  );

const isAnnotationPassthroughTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(target.closest('.stage-card-block, .freeform-note')) &&
  !Boolean(target.closest('button, select, textarea, .note-format-toolbar'));

const pointPathCommand = (command: 'M' | 'L', point: ScenePoint) => `${command} ${Math.round(point[0])} ${Math.round(point[1])}`;

const getBufferedConnectorEndpoints = (start: ScenePoint, end: ScenePoint): { start: ScenePoint; end: ScenePoint } => {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const distance = Math.hypot(dx, dy);
  if (distance <= connectorGap * 2) return { start, end };
  const unitX = dx / distance;
  const unitY = dy / distance;
  return {
    start: [start[0] + unitX * connectorGap, start[1] + unitY * connectorGap],
    end: [end[0] - unitX * connectorGap, end[1] - unitY * connectorGap]
  };
};

const getHorizontalBezierControlPoints = (start: ScenePoint, end: ScenePoint) => {
  const dx = end[0] - start[0];
  const direction = dx >= 0 ? 1 : -1;
  const handle = clamp(Math.abs(dx) * 0.55, 36, 160);
  return {
    first: [start[0] + handle * direction, start[1]] as ScenePoint,
    second: [end[0] - handle * direction, end[1]] as ScenePoint
  };
};

const getSideVector = (side: SceneArrowEndpointRef['side'] | undefined): ScenePoint => {
  if (side === 'left') return [-1, 0];
  if (side === 'right') return [1, 0];
  if (side === 'top') return [0, -1];
  if (side === 'bottom') return [0, 1];
  return [1, 0];
};

const getSemanticBezierControlPoints = (arrow: SceneArrow, start: ScenePoint, end: ScenePoint) => {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const handle = clamp(Math.max(Math.abs(dx), Math.abs(dy)) * 0.42, 36, 150);
  const sourceVector = getSideVector(arrow.sourceRef?.side);
  const targetVector = getSideVector(arrow.targetRef?.side);
  return {
    first: [start[0] + sourceVector[0] * handle, start[1] + sourceVector[1] * handle] as ScenePoint,
    second: [end[0] + targetVector[0] * handle, end[1] + targetVector[1] * handle] as ScenePoint
  };
};

const usesSemanticBezierControlPoints = (arrow: SceneArrow) =>
  arrow.sourceRef?.side === 'bottom' ||
  arrow.targetRef?.side === 'bottom' ||
  arrow.sourceRef?.side === 'top' ||
  arrow.targetRef?.side === 'top';

const withLegacyStageRelationshipRefs = (arrow: SceneArrow): SceneArrow => {
  if (arrow.sourceRef || arrow.targetRef || arrow.tracked !== true || !arrow.sourceStageBlockId || !arrow.targetStageBlockId) {
    return arrow;
  }
  return {
    ...arrow,
    sourceRef: { kind: 'stage', id: arrow.sourceStageBlockId, side: 'right' },
    targetRef: { kind: 'stage', id: arrow.targetStageBlockId, side: 'left' }
  };
};

const getAutomaticArrowPath = (arrow: SceneArrow, start: ScenePoint, end: ScenePoint) => {
  const controlPoints = usesSemanticBezierControlPoints(arrow)
    ? getSemanticBezierControlPoints(arrow, start, end)
    : getHorizontalBezierControlPoints(start, end);
  return `${pointPathCommand('M', start)} C ${Math.round(controlPoints.first[0])} ${Math.round(controlPoints.first[1])} ${Math.round(controlPoints.second[0])} ${Math.round(controlPoints.second[1])} ${Math.round(end[0])} ${Math.round(end[1])}`;
};

const getArrowRelationClassName = (arrow: SceneArrow) => {
  if (arrow.tracked) return 'is-flow';
  if (
    (arrow.sourceRef?.kind === 'stage' && arrow.targetRef?.kind === 'note') ||
    (arrow.sourceRef?.kind === 'note' && arrow.targetRef?.kind === 'stage')
  ) {
    return 'is-annotation';
  }
  return 'is-free';
};

const getArrowStrokeColor = (arrow: SceneArrow) => {
  if (arrow.tracked) return flowConnectorColor;
  if (getArrowRelationClassName(arrow) === 'is-annotation') return annotationConnectorColor;
  return connectorColor;
};

const getBoundsFromPoints = (points: ScenePoint[]): SceneBounds | null => {
  if (points.length === 0) return null;
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY)
  };
};

const getBoardContentBounds = (
  stageBlocks: Array<{ x: number; y: number }>,
  notes: SceneNote[],
  arrows: SceneArrow[],
  strokes: SceneStroke[]
): SceneBounds | null => {
  const points: ScenePoint[] = [];
  stageBlocks.forEach((stageBlock) => {
    points.push([stageBlock.x, stageBlock.y], [stageBlock.x + stageBlockWidth, stageBlock.y + stageBlockHeight]);
  });
  notes.forEach((note) => {
    points.push([note.x, note.y], [note.x + freeformNoteWidth, note.y + freeformNoteHeight]);
  });
  arrows.forEach((arrow) => {
    points.push(arrow.start, arrow.end);
  });
  strokes.forEach((stroke) => {
    points.push(...stroke.points);
  });
  return getBoundsFromPoints(points);
};

const expandMinimapBounds = (bounds: SceneBounds): SceneBounds => {
  const width = Math.max(bounds.width, minimapMinWorldWidth);
  const height = Math.max(bounds.height, minimapMinWorldHeight);
  const centerX = bounds.minX + bounds.width / 2;
  const centerY = bounds.minY + bounds.height / 2;
  const minX = Math.round(centerX - width / 2);
  const minY = Math.round(centerY - height / 2);
  return {
    minX,
    minY,
    maxX: minX + width,
    maxY: minY + height,
    width,
    height
  };
};

const getWorldPointFromMinimapEvent = (event: React.PointerEvent<HTMLElement>, bounds: SceneBounds): ScenePoint | null => {
  const previewRect = event.currentTarget.getBoundingClientRect();
  if (previewRect.width <= 0 || previewRect.height <= 0) return null;
  const scale = Math.min(previewRect.width / bounds.width, previewRect.height / bounds.height);
  if (!Number.isFinite(scale) || scale <= 0) return null;
  const renderedWidth = bounds.width * scale;
  const renderedHeight = bounds.height * scale;
  const offsetX = (previewRect.width - renderedWidth) / 2;
  const offsetY = (previewRect.height - renderedHeight) / 2;
  return [
    bounds.minX + clamp(event.clientX - previewRect.left - offsetX, 0, renderedWidth) / scale,
    bounds.minY + clamp(event.clientY - previewRect.top - offsetY, 0, renderedHeight) / scale
  ];
};

export const BoardWindow = ({ cardId }: { cardId: string }) => {
  const {
    state,
    isLoaded,
    flushStateAction,
    createStageCardBlockAction,
    updateStageCardBlockAction,
    deleteStageCardBlockAction,
    markCurrentStageBlockAction,
    saveBoardSceneAction,
    restoreBoardSnapshotAction
  } = useLeapNoteStore();
  const card = state.cards.find((item) => item.id === cardId);
  const stageBlocks = getStageBlocksForCard(state, cardId);
  const boardScene = getBoardSceneForCard(state, cardId);
  const scene = readScene(boardScene?.sceneJson);
  const latestSceneRef = useRef(scene);
  latestSceneRef.current = scene;
  const currentStage = getCurrentStageText(state, cardId);
  const [activeTool, setActiveTool] = useState<BoardTool>('select');
  const [selectedElement, setSelectedElement] = useState<BoardElementSelection | null>(null);
  const [activeArrowTarget, setActiveArrowTarget] = useState<SceneArrowEndpointRef | null>(null);
  const [activeArrowRelation, setActiveArrowRelation] = useState<ArrowPreviewRelation>('free');
  const [stageDragPreview, setStageDragPreview] = useState<{ stageBlockId: string; x: number; y: number } | null>(null);
  const [noteDragPreview, setNoteDragPreview] = useState<{ noteId: string; x: number; y: number } | null>(null);
  const [panPreview, setPanPreview] = useState<ScenePoint | null>(null);
  const [arrowEndpointDragPreview, setArrowEndpointDragPreview] = useState<SceneArrow | null>(null);
  const zoom = scene.zoom;
  const pan = panPreview ?? scene.pan;
  const [penColor, setPenColor] = useState('#111827');
  const [penWidth, setPenWidth] = useState(3);
  const [, setDraftVersion] = useState(0);
  const draftStrokeRef = useRef<SceneStroke | null>(null);
  const draftArrowRef = useRef<SceneArrow | null>(null);
  const draftEraseRef = useRef<EraseDraft | null>(null);
  const erasingRef = useRef(false);
  const stageDragRef = useRef<{ stageBlockId: string; offset: ScenePoint; lastPosition: ScenePoint } | null>(null);
  const noteDragRef = useRef<{ noteId: string; offset: ScenePoint; lastPosition: ScenePoint } | null>(null);
  const panDragRef = useRef<{ startClient: ScenePoint; startPan: ScenePoint; lastPan: ScenePoint } | null>(null);
  const arrowEndpointDragRef = useRef<{ arrowId: string; endpoint: ArrowEndpoint; lastArrow: SceneArrow } | null>(null);
  const canvasRef = useRef<HTMLElement | null>(null);
  const strokeLayerRef = useRef<SVGSVGElement | null>(null);
  const draftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draftCanvasContextRef = useRef<CanvasRenderingContext2D | null>(null);
  const lastDraftViewportPointRef = useRef<ScenePoint | null>(null);
  const pendingDraftCanvasClearStrokeIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isLoaded) return;
    void Promise.resolve(showCurrentWindow()).catch(() => undefined);
  }, [isLoaded]);

  useEffect(() => {
    const pendingStrokeId = pendingDraftCanvasClearStrokeIdRef.current;
    if (!pendingStrokeId) return;
    if (!scene.strokes.some((stroke) => stroke.id === pendingStrokeId)) return;
    pendingDraftCanvasClearStrokeIdRef.current = null;
    clearDraftCanvas();
  }, [scene.strokes]);

  if (!isLoaded) {
    return (
      <WindowShell title="" className="board-window" onBeforeClose={flushStateAction}>
        <main className="board-body freeform-board-body board-loading-body" aria-label="画板加载中" />
      </WindowShell>
    );
  }

  const boardTitle = card?.title ?? '画板';
  const currentStageBlockId = card?.currentStageBlockId ?? null;

  const rerenderDraft = () => setDraftVersion((version) => version + 1);

  const saveScene = (nextScene: FreeformScene) => {
    const persistedScene = {
      ...nextScene,
      history: limitSceneHistory(nextScene.history)
    };
    latestSceneRef.current = persistedScene;
    saveBoardSceneAction(cardId, persistedScene);
  };

  const appendHistory = (
    nextScene: Omit<FreeformScene, 'history'>,
    item: SceneHistoryItem
  ): FreeformScene => ({
    ...nextScene,
    history: [...latestSceneRef.current.history, item]
  });

  const renderedStageBlocks = stageDragPreview
    ? stageBlocks.map((stageBlock) =>
        stageBlock.id === stageDragPreview.stageBlockId
          ? { ...stageBlock, x: stageDragPreview.x, y: stageDragPreview.y }
          : stageBlock
      )
    : stageBlocks;
  const renderedScene: FreeformScene = {
    ...scene,
    pan,
    notes: noteDragPreview
      ? scene.notes.map((note) =>
          note.id === noteDragPreview.noteId ? { ...note, x: noteDragPreview.x, y: noteDragPreview.y } : note
        )
      : scene.notes,
    arrows: arrowEndpointDragPreview
      ? scene.arrows.map((arrow) => (arrow.id === arrowEndpointDragPreview.id ? arrowEndpointDragPreview : arrow))
      : scene.arrows
  };

  const getViewportCenterStagePosition = (): ScenePoint => {
    const surfaceRect = canvasRef.current?.getBoundingClientRect();
    if (!surfaceRect || surfaceRect.width <= 0 || surfaceRect.height <= 0) return [160, 160];
    return [
      Math.round((surfaceRect.width / 2 - pan[0]) / zoom - stageBlockWidth / 2),
      Math.round((surfaceRect.height / 2 - pan[1]) / zoom - stageBlockHeight / 2)
    ];
  };

  const getStagePlacementAnchor = () => {
    if (selectedElement?.kind === 'stage') {
      const selectedStage = stageBlocks.find((stageBlock) => stageBlock.id === selectedElement.id);
      if (selectedStage) return selectedStage;
    }
    if (currentStageBlockId) {
      const currentStage = stageBlocks.find((stageBlock) => stageBlock.id === currentStageBlockId);
      if (currentStage) return currentStage;
    }
    return stageBlocks.at(-1) ?? null;
  };

  const stagePositionOverlaps = (position: ScenePoint) =>
    stageBlocks.some(
      (stageBlock) =>
        position[0] < stageBlock.x + stageBlockWidth &&
        position[0] + stageBlockWidth > stageBlock.x &&
        position[1] < stageBlock.y + stageBlockHeight &&
        position[1] + stageBlockHeight > stageBlock.y
    );

  const findAvailableStagePosition = (start: ScenePoint): ScenePoint => {
    const startX = Math.round(start[0]);
    const startY = Math.round(start[1]);
    for (let column = 0; column < 24; column += 1) {
      const candidate: ScenePoint = [startX + column * stagePlacementStepX, startY];
      if (!stagePositionOverlaps(candidate)) return candidate;
    }
    for (let row = 1; row <= 8; row += 1) {
      for (let column = 0; column < 8; column += 1) {
        const candidate: ScenePoint = [startX + column * stagePlacementStepX, startY + row * stagePlacementStepY];
        if (!stagePositionOverlaps(candidate)) return candidate;
      }
    }
    return [startX + stageBlocks.length * stagePlacementGap, startY + stageBlocks.length * stagePlacementGap];
  };

  const getNextStageBlockPosition = (): ScenePoint => {
    const anchor = getStagePlacementAnchor();
    if (anchor) return findAvailableStagePosition([anchor.x + stagePlacementStepX, anchor.y]);
    return findAvailableStagePosition(getViewportCenterStagePosition());
  };

  const addStageBlock = () => {
    const [x, y] = getNextStageBlockPosition();
    const stageBlockId = createStageCardBlockAction(cardId, '', x, y);
    saveScene(appendHistory(latestSceneRef.current, { kind: 'stage', id: stageBlockId }));
  };

  const addNote = () => {
    const note: SceneNote = {
      id: createId('note'),
      text: '',
      x: 260 + latestSceneRef.current.notes.length * 24,
      y: 220 + latestSceneRef.current.notes.length * 20
    };
    saveScene(
      appendHistory(
        {
          ...latestSceneRef.current,
          notes: [...latestSceneRef.current.notes, note]
        },
        { kind: 'note', id: note.id }
      )
    );
  };

  const updateNote = (noteId: string, text: string) => {
    saveScene({
      ...latestSceneRef.current,
      notes: latestSceneRef.current.notes.map((note) =>
        note.id === noteId
          ? {
              ...note,
              text,
              formats: note.formats
                ?.map((format) => ({ ...format, end: Math.min(format.end, text.length) }))
                .filter((format) => format.end > format.start)
            }
          : note
      )
    });
  };

  const updateNoteFormat = (
    noteId: string,
    selection: { start: number; end: number },
    format: Partial<Omit<SceneNoteTextFormat, 'start' | 'end'>>
  ) => {
    saveScene({
      ...latestSceneRef.current,
      notes: latestSceneRef.current.notes.map((note) => {
        if (note.id !== noteId || selection.end <= selection.start) return note;
        const existingFormats = note.formats ?? [];
        const matchingFormat = existingFormats.find(
          (item) => item.start === selection.start && item.end === selection.end
        );
        const nextFormat: SceneNoteTextFormat = {
          start: selection.start,
          end: selection.end,
          ...(matchingFormat ?? {}),
          ...format
        };
        return {
          ...note,
          formats: matchingFormat
            ? existingFormats.map((item) =>
                item.start === selection.start && item.end === selection.end ? nextFormat : item
              )
            : [...existingFormats, nextFormat]
        };
      })
    });
  };

  const hasArrowEndpointOnElement = (arrow: SceneArrow, kind: 'stage' | 'note', id: string) =>
    (arrow.sourceRef?.kind === kind && arrow.sourceRef.id === id) ||
    (arrow.targetRef?.kind === kind && arrow.targetRef.id === id) ||
    (kind === 'stage' &&
      arrow.tracked === true &&
      (arrow.sourceStageBlockId === id || arrow.targetStageBlockId === id));

  const appendDeleteHistory = (nextScene: Omit<FreeformScene, 'history'>, deletedElementId: string): FreeformScene => ({
    ...nextScene,
    history: [
      ...latestSceneRef.current.history,
      {
        kind: 'delete',
        id: deletedElementId,
        previousScene: withoutSceneHistory(latestSceneRef.current),
        previousStageBlocks: stageBlocks,
        previousCurrentStageBlockId: currentStageBlockId
      }
    ]
  });

  const deleteBoardElement = (selection: BoardElementSelection | null = selectedElement) => {
    if (!selection) return;

    if (selection.kind === 'arrow') {
      if (!latestSceneRef.current.arrows.some((arrow) => arrow.id === selection.id)) return;
      saveScene(
        appendDeleteHistory(
          {
            ...latestSceneRef.current,
            arrows: latestSceneRef.current.arrows.filter((arrow) => arrow.id !== selection.id)
          },
          selection.id
        )
      );
    }

    if (selection.kind === 'note') {
      if (!latestSceneRef.current.notes.some((note) => note.id === selection.id)) return;
      saveScene(
        appendDeleteHistory(
          {
            ...latestSceneRef.current,
            notes: latestSceneRef.current.notes.filter((note) => note.id !== selection.id),
            arrows: latestSceneRef.current.arrows.filter((arrow) => !hasArrowEndpointOnElement(arrow, 'note', selection.id))
          },
          selection.id
        )
      );
    }

    if (selection.kind === 'stage') {
      if (!stageBlocks.some((stageBlock) => stageBlock.id === selection.id)) return;
      saveScene(
        appendDeleteHistory(
          {
            ...latestSceneRef.current,
            arrows: latestSceneRef.current.arrows.filter((arrow) => !hasArrowEndpointOnElement(arrow, 'stage', selection.id))
          },
          selection.id
        )
      );
      deleteStageCardBlockAction(selection.id);
    }

    setSelectedElement(null);
  };

  const updateZoom = (nextZoom: number) => {
    const normalizedZoom = Number(clamp(nextZoom, 0.5, 1.6).toFixed(2));
    saveScene({ ...latestSceneRef.current, zoom: normalizedZoom });
  };

  const getPointerPoint = (event: React.PointerEvent): ScenePoint => {
    const surfaceRect = event.currentTarget.getBoundingClientRect();
    return [
      (event.clientX - surfaceRect.left - pan[0]) / zoom,
      (event.clientY - surfaceRect.top - pan[1]) / zoom
    ];
  };

  const getViewportPoint = (event: React.PointerEvent): ScenePoint => {
    const surfaceRect = event.currentTarget.getBoundingClientRect();
    return [event.clientX - surfaceRect.left, event.clientY - surfaceRect.top];
  };

  const eraseStrokesAtPoint = (strokes: SceneStroke[], point: ScenePoint) => {
    const nextStrokes: SceneStroke[] = [];
    let changed = false;
    strokes.forEach((stroke) => {
      const splitStroke = splitStrokeAtPoint(stroke, point);
      if (!splitStroke) {
        nextStrokes.push(stroke);
        return;
      }
      changed = true;
      nextStrokes.push(...splitStroke);
    });

    return changed ? nextStrokes : null;
  };

  const undoScene = () => {
    const lastItem = latestSceneRef.current.history.at(-1);
    if (!lastItem) return;
    if (lastItem.kind === 'delete') {
      const restoredScene = {
        ...lastItem.previousScene,
        history: latestSceneRef.current.history.slice(0, -1)
      };
      restoreBoardSnapshotAction(cardId, {
        stageBlocks: lastItem.previousStageBlocks,
        currentStageBlockId: lastItem.previousCurrentStageBlockId,
        sceneJson: restoredScene
      });
      latestSceneRef.current = restoredScene;
      setSelectedElement(null);
      return;
    }
    if (lastItem.kind === 'stage') {
      deleteStageCardBlockAction(lastItem.id);
      saveScene({
        ...latestSceneRef.current,
        history: latestSceneRef.current.history.slice(0, -1)
      });
      setSelectedElement(null);
      return;
    }
    saveScene({
      ...latestSceneRef.current,
      notes: latestSceneRef.current.notes.filter((note) => lastItem.kind !== 'note' || note.id !== lastItem.id),
      texts: latestSceneRef.current.texts.filter((item) => lastItem.kind !== 'text' || item.id !== lastItem.id),
      strokes: latestSceneRef.current.strokes.filter((stroke) => lastItem.kind !== 'stroke' || stroke.id !== lastItem.id),
      arrows: latestSceneRef.current.arrows.filter((arrow) => lastItem.kind !== 'arrow' || arrow.id !== lastItem.id),
      history: latestSceneRef.current.history.slice(0, -1)
    });
  };

  const prepareDraftCanvas = () => {
    const canvas = draftCanvasRef.current;
    const surface = canvasRef.current;
    if (!canvas || !surface) return null;
    const surfaceRect = surface.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(surfaceRect.width * scale));
    const height = Math.max(1, Math.round(surfaceRect.height * scale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    draftCanvasContextRef.current = context;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.scale(scale, scale);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = penWidth * zoom;
    context.strokeStyle = penColor;
    return context;
  };

  const clearDraftCanvas = () => {
    const canvas = draftCanvasRef.current;
    if (!canvas) return;
    const context = draftCanvasContextRef.current;
    context?.clearRect(0, 0, canvas.width, canvas.height);
    draftCanvasContextRef.current = null;
    lastDraftViewportPointRef.current = null;
  };

  const beginDrawing = (point: ScenePoint, viewportPoint: ScenePoint) => {
    draftStrokeRef.current = {
      id: createId('stroke'),
      points: [point],
      color: penColor,
      width: penWidth
    };
    const context = prepareDraftCanvas();
    context?.beginPath();
    context?.moveTo(viewportPoint[0], viewportPoint[1]);
    lastDraftViewportPointRef.current = viewportPoint;
  };

  const appendDrawingPoint = (point: ScenePoint, viewportPoint?: ScenePoint) => {
    const stroke = draftStrokeRef.current;
    if (!stroke) return;
    const lastPoint = stroke.points.at(-1);
    if (lastPoint && lastPoint[0] === point[0] && lastPoint[1] === point[1]) return;
    stroke.points.push(point);
    if (!viewportPoint) return;
    const context = draftCanvasContextRef.current;
    if (!context) return;
    const lastViewportPoint = lastDraftViewportPointRef.current;
    context.beginPath();
    if (lastViewportPoint) context.moveTo(lastViewportPoint[0], lastViewportPoint[1]);
    else context.moveTo(viewportPoint[0], viewportPoint[1]);
    context.lineTo(viewportPoint[0], viewportPoint[1]);
    context.stroke();
    lastDraftViewportPointRef.current = viewportPoint;
  };

  const moveDrawing = (point: ScenePoint, viewportPoint: ScenePoint) => {
    appendDrawingPoint(point, viewportPoint);
  };

  const finishDrawing = () => {
    const stroke = draftStrokeRef.current;
    draftStrokeRef.current = null;
    if (!stroke || stroke.points.length < 2) {
      clearDraftCanvas();
      return;
    }
    pendingDraftCanvasClearStrokeIdRef.current = stroke.id;
    saveScene(
      appendHistory(
        {
          ...latestSceneRef.current,
          strokes: [...latestSceneRef.current.strokes, stroke]
        },
        { kind: 'stroke', id: stroke.id }
      )
    );
  };

  const getArrowPreviewRelation = (arrow: SceneArrow): ArrowPreviewRelation => {
    const normalized = normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, arrow);
    if (normalized.sourceRef?.kind === 'stage' && normalized.targetRef?.kind === 'stage' && normalized.tracked) return 'flow';
    if (
      (normalized.sourceRef?.kind === 'stage' && normalized.targetRef?.kind === 'note') ||
      (normalized.sourceRef?.kind === 'note' && normalized.targetRef?.kind === 'stage')
    ) {
      return 'annotation';
    }
    return 'free';
  };

  const beginArrow = (point: ScenePoint, sourceRef?: SceneArrowEndpointRef) => {
    draftArrowRef.current = {
      id: createId('arrow'),
      start: point,
      end: point,
      color: penColor,
      width: penWidth,
      tracked: false,
      sourceRef
    };
    rerenderDraft();
  };

  const beginArrowFromElement = (event: React.PointerEvent<HTMLElement>, ref: SceneArrowEndpointRef) => {
    if (activeTool !== 'arrow') return;
    event.stopPropagation();
    const point = getWorldPointFromElementEvent(event);
    if (!point) return;
    const sourceRef = getConnectableElementRefAtPoint(renderedStageBlocks, renderedScene.notes, ref, point) ?? ref;
    beginArrow(point, sourceRef);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const moveArrow = (point: ScenePoint) => {
    if (!draftArrowRef.current) return;
    const snapTarget = findConnectableElementNearPoint(
      renderedStageBlocks,
      renderedScene.notes,
      point,
      draftArrowRef.current.sourceRef
    );
    setActiveArrowTarget(snapTarget?.ref ?? null);
    const nextDraft = normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, {
      ...draftArrowRef.current,
      end: point,
      targetRef: snapTarget?.ref
    });
    setActiveArrowRelation(getArrowPreviewRelation(nextDraft));
    draftArrowRef.current = nextDraft;
    rerenderDraft();
  };

  const finishArrow = () => {
    let draftArrow = draftArrowRef.current;
    draftArrowRef.current = null;
    setActiveArrowTarget(null);
    setActiveArrowRelation('free');
    if (draftArrow) {
      const sourceRef =
        draftArrow.sourceRef ??
        findConnectableElementNearPoint(renderedStageBlocks, renderedScene.notes, draftArrow.start, draftArrow.targetRef)?.ref;
      const targetRef =
        draftArrow.targetRef ??
        findConnectableElementNearPoint(renderedStageBlocks, renderedScene.notes, draftArrow.end, sourceRef)?.ref;
      draftArrow = {
        ...draftArrow,
        sourceRef,
        targetRef
      };
    }
    if (!draftArrow || Math.hypot(draftArrow.end[0] - draftArrow.start[0], draftArrow.end[1] - draftArrow.start[1]) < 8) {
      rerenderDraft();
      return;
    }
    const arrow = normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, draftArrow);
    if (
      arrow.tracked &&
      arrow.sourceStageBlockId &&
      arrow.targetStageBlockId &&
      (arrow.sourceStageBlockId === arrow.targetStageBlockId || createsStageCycle(arrow.sourceStageBlockId, arrow.targetStageBlockId))
    ) {
      rerenderDraft();
      return;
    }
    saveScene(
      appendHistory(
        {
          ...latestSceneRef.current,
          arrows: [...latestSceneRef.current.arrows, arrow]
        },
        { kind: 'arrow', id: arrow.id }
      )
    );
    rerenderDraft();
  };

  const createsStageCycle = (sourceStageBlockId: string, targetStageBlockId: string) => {
    const nextBySource = new Map<string, string[]>();
    latestSceneRef.current.arrows.forEach((arrow) => {
      if (!arrow.tracked || !arrow.sourceStageBlockId || !arrow.targetStageBlockId) return;
      nextBySource.set(arrow.sourceStageBlockId, [...(nextBySource.get(arrow.sourceStageBlockId) ?? []), arrow.targetStageBlockId]);
    });
    nextBySource.set(sourceStageBlockId, [...(nextBySource.get(sourceStageBlockId) ?? []), targetStageBlockId]);

    const visited = new Set<string>();
    const canReachSource = (stageBlockId: string): boolean => {
      if (stageBlockId === sourceStageBlockId) return true;
      if (visited.has(stageBlockId)) return false;
      visited.add(stageBlockId);
      return (nextBySource.get(stageBlockId) ?? []).some(canReachSource);
    };
    return canReachSource(targetStageBlockId);
  };

  const beginErase = (point: ScenePoint) => {
    erasingRef.current = true;
    draftEraseRef.current = {
      strokes: latestSceneRef.current.strokes,
      changed: false
    };
    moveErase(point);
  };

  const moveErase = (point: ScenePoint) => {
    const draft = draftEraseRef.current;
    if (!draft) return;
    const nextStrokes = eraseStrokesAtPoint(draft.strokes, point);
    if (!nextStrokes) return;
    draftEraseRef.current = {
      strokes: nextStrokes,
      changed: true
    };
    rerenderDraft();
  };

  const finishErase = () => {
    const draft = draftEraseRef.current;
    draftEraseRef.current = null;
    erasingRef.current = false;
    if (!draft?.changed) return;
    saveScene(
      appendDeleteHistory(
        {
          ...latestSceneRef.current,
          strokes: draft.strokes
        },
        createId('erase')
      )
    );
    rerenderDraft();
  };

  const getWorldPointFromElementEvent = (event: React.PointerEvent<Element>): ScenePoint | null => {
    const surface = event.currentTarget.closest('.freeform-canvas') as HTMLElement | null;
    const rect = surface?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return [(event.clientX - rect.left - pan[0]) / zoom, (event.clientY - rect.top - pan[1]) / zoom];
  };

  const beginStageDrag = (event: React.PointerEvent<HTMLElement>, stageBlockId: string) => {
    if (activeTool !== 'select') return;
    event.stopPropagation();
    setSelectedElement({ kind: 'stage', id: stageBlockId });
    const stageBlock = stageBlocks.find((item) => item.id === stageBlockId);
    if (!stageBlock) return;
    const point = getWorldPointFromElementEvent(event);
    if (!point) return;
    stageDragRef.current = {
      stageBlockId,
      offset: [point[0] - stageBlock.x, point[1] - stageBlock.y],
      lastPosition: [stageBlock.x, stageBlock.y]
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const beginNoteDrag = (event: React.PointerEvent<HTMLElement>, noteId: string) => {
    if (activeTool !== 'select') return;
    event.stopPropagation();
    setSelectedElement({ kind: 'note', id: noteId });
    const note = latestSceneRef.current.notes.find((item) => item.id === noteId);
    if (!note) return;
    const point = getWorldPointFromElementEvent(event);
    if (!point) return;
    noteDragRef.current = {
      noteId,
      offset: [point[0] - note.x, point[1] - note.y],
      lastPosition: [note.x, note.y]
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const beginArrowPathDrag = (event: React.PointerEvent<SVGPathElement>, arrow: SceneArrow) => {
    if (activeTool !== 'select') return;
    event.stopPropagation();
    setSelectedElement({ kind: 'arrow', id: arrow.id });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const beginArrowEndpointDrag = (
    event: React.PointerEvent<SVGCircleElement>,
    arrow: SceneArrow,
    endpoint: ArrowEndpoint
  ) => {
    if (activeTool !== 'select') return;
    event.stopPropagation();
    setSelectedElement({ kind: 'arrow', id: arrow.id });
    arrowEndpointDragRef.current = { arrowId: arrow.id, endpoint, lastArrow: arrow };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const moveArrowEndpoint = (point: ScenePoint) => {
    const endpointDrag = arrowEndpointDragRef.current;
    if (!endpointDrag) return;
    const currentArrow =
      endpointDrag.lastArrow.id === arrowEndpointDragPreview?.id ? arrowEndpointDragPreview : endpointDrag.lastArrow;
    const excludedRef = endpointDrag.endpoint === 'start' ? currentArrow.targetRef : currentArrow.sourceRef;
    const snapTarget = findConnectableElementNearPoint(renderedStageBlocks, renderedScene.notes, point, excludedRef);
    setActiveArrowTarget(snapTarget?.ref ?? null);
    const nextArrow: SceneArrow = normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, {
      ...currentArrow,
      [endpointDrag.endpoint]: point,
      ...(endpointDrag.endpoint === 'start' ? { sourceRef: snapTarget?.ref } : { targetRef: snapTarget?.ref })
    });
    setActiveArrowRelation(getArrowPreviewRelation(nextArrow));
    arrowEndpointDragRef.current = { ...endpointDrag, lastArrow: nextArrow };
    setArrowEndpointDragPreview(nextArrow);
  };

  const finishArrowEndpointDrag = () => {
    const endpointDrag = arrowEndpointDragRef.current;
    arrowEndpointDragRef.current = null;
    setActiveArrowTarget(null);
    setActiveArrowRelation('free');
    setArrowEndpointDragPreview(null);
    if (!endpointDrag) return;
    const nextArrow = endpointDrag.lastArrow;
    if (
      nextArrow.tracked &&
      nextArrow.sourceStageBlockId &&
      nextArrow.targetStageBlockId &&
      (nextArrow.sourceStageBlockId === nextArrow.targetStageBlockId ||
        createsStageCycle(nextArrow.sourceStageBlockId, nextArrow.targetStageBlockId))
    ) {
      return;
    }
    saveScene({
      ...latestSceneRef.current,
      arrows: latestSceneRef.current.arrows.map((arrow) => (arrow.id === nextArrow.id ? nextArrow : arrow))
    });
  };

  const moveStageBlock = (point: ScenePoint) => {
    const stageDrag = stageDragRef.current;
    if (!stageDrag) return;
    const nextPosition: ScenePoint = [Math.round(point[0] - stageDrag.offset[0]), Math.round(point[1] - stageDrag.offset[1])];
    stageDragRef.current = { ...stageDrag, lastPosition: nextPosition };
    setStageDragPreview({
      stageBlockId: stageDrag.stageBlockId,
      x: nextPosition[0],
      y: nextPosition[1]
    });
  };

  const finishStageBlockDrag = () => {
    const stageDrag = stageDragRef.current;
    stageDragRef.current = null;
    setStageDragPreview(null);
    if (!stageDrag) return;
    updateStageCardBlockAction(stageDrag.stageBlockId, {
      x: stageDrag.lastPosition[0],
      y: stageDrag.lastPosition[1]
    });
  };

  const moveNote = (point: ScenePoint) => {
    const noteDrag = noteDragRef.current;
    if (!noteDrag) return;
    const nextPosition: ScenePoint = [Math.round(point[0] - noteDrag.offset[0]), Math.round(point[1] - noteDrag.offset[1])];
    noteDragRef.current = { ...noteDrag, lastPosition: nextPosition };
    setNoteDragPreview({
      noteId: noteDrag.noteId,
      x: nextPosition[0],
      y: nextPosition[1]
    });
  };

  const finishNoteDrag = () => {
    const noteDrag = noteDragRef.current;
    noteDragRef.current = null;
    setNoteDragPreview(null);
    if (!noteDrag) return;
    saveScene({
      ...latestSceneRef.current,
      notes: latestSceneRef.current.notes.map((note) =>
        note.id === noteDrag.noteId
          ? {
              ...note,
              x: noteDrag.lastPosition[0],
              y: noteDrag.lastPosition[1]
            }
          : note
      )
    });
  };

  const beginPanDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (activeTool !== 'select') return;
    panDragRef.current = {
      startClient: [event.clientX, event.clientY],
      startPan: latestSceneRef.current.pan,
      lastPan: latestSceneRef.current.pan
    };
  };

  const movePan = (event: React.PointerEvent<HTMLElement>) => {
    const panDrag = panDragRef.current;
    if (!panDrag) return;
    const nextPan: ScenePoint = [
      Math.round(panDrag.startPan[0] + event.clientX - panDrag.startClient[0]),
      Math.round(panDrag.startPan[1] + event.clientY - panDrag.startClient[1])
    ];
    panDragRef.current = { ...panDrag, lastPan: nextPan };
    setPanPreview(nextPan);
  };

  const finishPanDrag = () => {
    const panDrag = panDragRef.current;
    panDragRef.current = null;
    setPanPreview(null);
    if (!panDrag) return;
    saveScene({
      ...latestSceneRef.current,
      pan: panDrag.lastPan
    });
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    const canAnnotateThroughElement =
      (activeTool === 'draw' || activeTool === 'erase') && isAnnotationPassthroughTarget(event.target);
    if (isInteractiveTarget(event.target) && !canAnnotateThroughElement) return;
    if (activeTool === 'draw' || activeTool === 'erase') event.preventDefault();
    const point = getPointerPoint(event);
    const viewportPoint = getViewportPoint(event);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (activeTool === 'select') {
      setSelectedElement(null);
      beginPanDrag(event);
    }
    if (activeTool === 'draw') beginDrawing(point, viewportPoint);
    if (activeTool === 'erase') beginErase(point);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const point = getPointerPoint(event);
    const viewportPoint = getViewportPoint(event);
    if (stageDragRef.current) {
      moveStageBlock(point);
      return;
    }
    if (noteDragRef.current) {
      moveNote(point);
      return;
    }
    if (panDragRef.current) {
      movePan(event);
      return;
    }
    if (arrowEndpointDragRef.current) {
      moveArrowEndpoint(point);
      return;
    }
    if (draftStrokeRef.current) moveDrawing(point, viewportPoint);
    if (draftArrowRef.current) moveArrow(point);
    if (activeTool === 'erase' && erasingRef.current) moveErase(point);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const point = getPointerPoint(event);
    const viewportPoint = getViewportPoint(event);
    if (stageDragRef.current) {
      finishStageBlockDrag();
      return;
    }
    if (noteDragRef.current) {
      finishNoteDrag();
      return;
    }
    if (panDragRef.current) {
      finishPanDrag();
      return;
    }
    if (arrowEndpointDragRef.current) {
      finishArrowEndpointDrag();
      return;
    }
    if (draftStrokeRef.current) {
      appendDrawingPoint(point, viewportPoint);
      finishDrawing();
    }
    if (draftArrowRef.current) finishArrow();
    if (erasingRef.current) finishErase();
  };

  const handleWheel = (event: React.WheelEvent<HTMLElement>) => {
    event.preventDefault();
    if (event.deltaY === 0) return;
    updateZoom(latestSceneRef.current.zoom + (event.deltaY < 0 ? 0.1 : -0.1));
  };

  const eraserPreviewStrokes = draftEraseRef.current ? draftEraseRef.current.strokes : renderedScene.strokes;
  const renderedStrokes = eraserPreviewStrokes;
  const overviewStrokes = renderedScene.strokes;
  const stageBlockById = new Map(renderedStageBlocks.map((stageBlock) => [stageBlock.id, stageBlock]));
  const linkedStageBlockIds = new Set(
    renderedScene.arrows.flatMap((arrow) =>
      arrow.tracked === true && arrow.sourceStageBlockId && arrow.targetStageBlockId
        ? [arrow.sourceStageBlockId, arrow.targetStageBlockId]
        : []
    )
  );
  const getRelationshipEndpoints = (arrow: SceneArrow): { start: ScenePoint; end: ScenePoint } | null => {
    if (arrow.tracked !== true || !arrow.sourceStageBlockId || !arrow.targetStageBlockId) return null;
    const source = stageBlockById.get(arrow.sourceStageBlockId);
    const target = stageBlockById.get(arrow.targetStageBlockId);
    if (!source || !target) return null;
    const sourceCenter: ScenePoint = [source.x + stageBlockWidth / 2, source.y + stageBlockHeight / 2];
    const targetCenter: ScenePoint = [target.x + stageBlockWidth / 2, target.y + stageBlockHeight / 2];
    const sourceRef = getConnectableElementRefAtPoint(
      renderedStageBlocks,
      renderedScene.notes,
      { kind: 'stage', id: source.id },
      targetCenter
    );
    const targetRef = getConnectableElementRefAtPoint(
      renderedStageBlocks,
      renderedScene.notes,
      { kind: 'stage', id: target.id },
      sourceCenter
    );
    if (!sourceRef || !targetRef) return null;
    return resolveFloatingArrowEndpoints(renderedStageBlocks, renderedScene.notes, {
      ...arrow,
      sourceRef,
      targetRef
    });
  };
  const renderArrow = (arrow: SceneArrow): SceneArrow => {
    const floatingEndpoints = resolveFloatingArrowEndpoints(renderedStageBlocks, renderedScene.notes, arrow);
    if (floatingEndpoints) return { ...arrow, ...floatingEndpoints };
    const endpoints = getRelationshipEndpoints(arrow);
    if (!endpoints) return arrow;
    return { ...arrow, ...endpoints };
  };
  const renderedArrows = (draftArrowRef.current ? [...renderedScene.arrows, draftArrowRef.current] : renderedScene.arrows)
    .map((arrow) => normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, withLegacyStageRelationshipRefs(arrow)))
    .map(renderArrow);
  const boardContentBounds = getBoardContentBounds(renderedStageBlocks, renderedScene.notes, renderedArrows, overviewStrokes) ?? {
    minX: 0,
    minY: 0,
    maxX: stageBlockWidth,
    maxY: stageBlockHeight,
    width: stageBlockWidth,
    height: stageBlockHeight
  };
  const minimapBounds = expandMinimapBounds(boardContentBounds);
  const getArrowConnectorEndpoints = (arrow: SceneArrow) => getBufferedConnectorEndpoints(arrow.start, arrow.end);
  const getArrowPath = (arrow: SceneArrow) => {
    const endpoints = getArrowConnectorEndpoints(arrow);
    return getAutomaticArrowPath(arrow, endpoints.start, endpoints.end);
  };
  const recenterBoardAtWorldPoint = (worldPoint: ScenePoint) => {
    const surfaceRect = canvasRef.current?.getBoundingClientRect();
    if (!surfaceRect || surfaceRect.width <= 0 || surfaceRect.height <= 0) return;
    const nextPan: ScenePoint = [
      Math.round(surfaceRect.width / 2 - worldPoint[0] * latestSceneRef.current.zoom),
      Math.round(surfaceRect.height / 2 - worldPoint[1] * latestSceneRef.current.zoom)
    ];
    saveScene({ ...latestSceneRef.current, pan: nextPan });
  };
  const handleMinimapPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const worldPoint = getWorldPointFromMinimapEvent(event, minimapBounds);
    if (worldPoint) recenterBoardAtWorldPoint(worldPoint);
  };
  const handleMinimapKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    recenterBoardAtWorldPoint([
      minimapBounds.minX + minimapBounds.width / 2,
      minimapBounds.minY + minimapBounds.height / 2
    ]);
  };
  const activeArrowAnchorSideFor = (kind: 'stage' | 'note', id: string): SceneArrowEndpointRef['side'] | null => {
    const activeArrow = arrowEndpointDragPreview ?? draftArrowRef.current;
    if (!activeArrow) return null;
    const normalizedArrow = normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, activeArrow);
    if (normalizedArrow.sourceRef?.kind === kind && normalizedArrow.sourceRef.id === id) return normalizedArrow.sourceRef.side;
    if (normalizedArrow.targetRef?.kind === kind && normalizedArrow.targetRef.id === id) return normalizedArrow.targetRef.side;
    return null;
  };
  const gridSize = gridBaseSize * zoom;
  const canvasStyle = {
    backgroundPosition: `${pan[0] % gridSize}px ${pan[1] % gridSize}px`,
    backgroundSize: `${gridSize}px ${gridSize}px`
  };
  const strokeLayerStyle = {
    left: virtualCanvasMin,
    top: virtualCanvasMin,
    width: virtualCanvasSize,
    height: virtualCanvasSize
  };
  return (
    <WindowShell title="" className="board-window" onBeforeClose={flushStateAction}>
      <main className="board-body freeform-board-body">
        <BoardToolbar
          activeTool={activeTool}
          title={boardTitle}
          sceneHistory={scene.history}
          hasSelection={Boolean(selectedElement)}
          onToolChange={setActiveTool}
          onAddNote={addNote}
          onAddStage={addStageBlock}
          onUndo={undoScene}
          onDeleteSelection={() => deleteBoardElement()}
        />
        <section
          className={`freeform-canvas tool-${activeTool}`}
          ref={canvasRef}
          aria-label="自由白板画布"
          style={canvasStyle}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
        >
          <div className="board-side-toolbar" aria-label="画布工具">
            <div className="tool-popover-anchor">
              <button
                className={activeTool === 'draw' ? 'is-active' : ''}
                type="button"
                aria-label="手绘"
                title="手绘"
                onClick={() => setActiveTool('draw')}
              >
                <PenLine size={18} />
              </button>
              {activeTool === 'draw' && (
                <div className="pen-popover" aria-label="画笔设置">
                  <select
                    className="sr-only-pen-select"
                    aria-label="画笔颜色"
                    value={penColor}
                    onChange={(event) => setPenColor(event.target.value)}
                  >
                    {penColors.map((color) => (
                      <option key={color.value} value={color.value}>
                        {color.label}
                      </option>
                    ))}
                  </select>
                  <div className="pen-color-swatches">
                    {penColors.map((color) => (
                      <button
                        key={color.value}
                        className={penColor === color.value ? 'is-selected' : ''}
                        type="button"
                        aria-label={`画笔颜色 ${color.label}`}
                        title={color.label}
                        style={{ backgroundColor: color.value }}
                        onClick={() => setPenColor(color.value)}
                      />
                    ))}
                  </div>
                  <label className="pen-width-control">
                    <span>粗细</span>
                    <input
                      aria-label="画笔粗细"
                      max="14"
                      min="2"
                      step="1"
                      type="range"
                      value={penWidth}
                      onChange={(event) => setPenWidth(Number(event.target.value))}
                    />
                    <em>{penWidth}</em>
                  </label>
                </div>
              )}
            </div>
            <button
              className={activeTool === 'erase' ? 'is-active' : ''}
              type="button"
              aria-label="橡皮擦"
              title="橡皮擦"
              onClick={() => setActiveTool('erase')}
            >
              <Eraser size={18} />
            </button>
          </div>
          <div className="board-summary-card">
            <div className="summary-meta">
              <span>当前阶段：{currentStage}</span>
            </div>
          </div>
          <div className="freeform-world" style={{ transform: `translate(${pan[0]}px, ${pan[1]}px) scale(${zoom})` }}>
            <svg
              className={`freeform-strokes ${activeTool === 'select' ? 'is-select-mode' : ''}`}
              ref={strokeLayerRef}
              style={strokeLayerStyle}
              viewBox={`${virtualCanvasMin} ${virtualCanvasMin} ${virtualCanvasSize} ${virtualCanvasSize}`}
            >
              {renderedStrokes.map((stroke) => (
                <polyline
                  key={stroke.id}
                  fill="none"
                  points={stroke.points.map((point) => point.join(',')).join(' ')}
                  stroke={stroke.color}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={stroke.width}
                />
              ))}
              {renderedArrows.map((arrow) => (
                <g
                  key={arrow.id}
                  className={`freeform-arrow ${getArrowRelationClassName(arrow)} ${selectedElement?.kind === 'arrow' && selectedElement.id === arrow.id ? 'is-selected' : ''}`}
                >
                  <path
                    aria-label="选择箭头"
                    className="freeform-arrow-hit-target"
                    pointerEvents={activeTool === 'select' ? 'stroke' : 'none'}
                    d={getArrowPath(arrow)}
                    fill="none"
                    stroke="transparent"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={Math.max(16, arrow.width + 12)}
                    onPointerDown={(event) => beginArrowPathDrag(event, arrow)}
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedElement({ kind: 'arrow', id: arrow.id });
                    }}
                  />
                  <path
                    d={getArrowPath(arrow)}
                    fill="none"
                    stroke={getArrowStrokeColor(arrow)}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={getArrowRelationClassName(arrow) === 'is-annotation' ? '7 8' : undefined}
                    strokeWidth={connectorWidth}
                  />
                  <circle
                    className="freeform-arrow-anchor-hit-target"
                    cx={getArrowConnectorEndpoints(arrow).start[0]}
                    cy={getArrowConnectorEndpoints(arrow).start[1]}
                    fill="transparent"
                    pointerEvents={activeTool === 'select' ? 'all' : 'none'}
                    r={12}
                    onPointerDown={(event) => beginArrowEndpointDrag(event, arrow, 'start')}
                  />
                  <circle
                    className="freeform-arrow-anchor"
                    cx={getArrowConnectorEndpoints(arrow).start[0]}
                    cy={getArrowConnectorEndpoints(arrow).start[1]}
                    fill={getArrowStrokeColor(arrow)}
                    pointerEvents={activeTool === 'select' ? 'auto' : 'none'}
                    r={connectorAnchorRadius}
                    onPointerDown={(event) => beginArrowEndpointDrag(event, arrow, 'start')}
                  />
                  <circle
                    className="freeform-arrow-anchor-hit-target"
                    cx={getArrowConnectorEndpoints(arrow).end[0]}
                    cy={getArrowConnectorEndpoints(arrow).end[1]}
                    fill="transparent"
                    pointerEvents={activeTool === 'select' ? 'all' : 'none'}
                    r={12}
                    onPointerDown={(event) => beginArrowEndpointDrag(event, arrow, 'end')}
                  />
                  <circle
                    className="freeform-arrow-anchor"
                    cx={getArrowConnectorEndpoints(arrow).end[0]}
                    cy={getArrowConnectorEndpoints(arrow).end[1]}
                    fill={getArrowStrokeColor(arrow)}
                    pointerEvents={activeTool === 'select' ? 'auto' : 'none'}
                    r={connectorAnchorRadius}
                    onPointerDown={(event) => beginArrowEndpointDrag(event, arrow, 'end')}
                  />
                </g>
              ))}
            </svg>
            {renderedScene.notes.map((note) => (
              <FreeformNote
                key={note.id}
                note={note}
                isArrowToolActive={activeTool === 'arrow'}
                isArrowTarget={activeArrowTarget?.kind === 'note' && activeArrowTarget.id === note.id}
                isSelected={selectedElement?.kind === 'note' && selectedElement.id === note.id}
                arrowRelation={activeArrowRelation}
                activeAnchorSide={activeArrowAnchorSideFor('note', note.id)}
                onSelect={(noteId) => setSelectedElement({ kind: 'note', id: noteId })}
                onChange={updateNote}
                onFormat={updateNoteFormat}
                onDragStart={(noteId, event) => beginNoteDrag(event, noteId)}
                onArrowStart={(noteId, event) => beginArrowFromElement(event, { kind: 'note', id: noteId, side: 'right' })}
              />
            ))}
            {renderedStageBlocks.map((stageBlock) => (
              <StageCardBlockView
                key={stageBlock.id}
                stageBlock={stageBlock}
                isCurrent={currentStageBlockId === stageBlock.id}
                isArrowToolActive={activeTool === 'arrow'}
                isAnnotationToolActive={activeTool === 'draw' || activeTool === 'erase'}
                isLinked={linkedStageBlockIds.has(stageBlock.id)}
                isArrowTarget={activeArrowTarget?.kind === 'stage' && activeArrowTarget.id === stageBlock.id}
                isSelected={selectedElement?.kind === 'stage' && selectedElement.id === stageBlock.id}
                arrowRelation={activeArrowRelation}
                activeAnchorSide={activeArrowAnchorSideFor('stage', stageBlock.id)}
                onSelect={(stageBlockId) => setSelectedElement({ kind: 'stage', id: stageBlockId })}
                onUpdate={updateStageCardBlockAction}
                onDragStart={(stageBlockId, event) => beginStageDrag(event, stageBlockId)}
                onArrowStart={(stageBlockId, event) => beginArrowFromElement(event, { kind: 'stage', id: stageBlockId, side: 'right' })}
                onMarkCurrent={(stageBlockId) => markCurrentStageBlockAction(cardId, stageBlockId)}
              />
            ))}
          </div>
          <canvas className="freeform-draft-canvas" ref={draftCanvasRef} aria-hidden="true" />
          <div className="board-minimap" aria-label="MiniMap">
            <div className="minimap-header">
              <span>MiniMap</span>
              <em>{Math.round(zoom * 100)}%</em>
            </div>
            <div
              className="minimap-preview"
              role="button"
              tabIndex={0}
              aria-label="点击小地图定位画布"
              onPointerDown={handleMinimapPointerDown}
              onKeyDown={handleMinimapKeyDown}
            >
              <svg
                className="minimap-svg"
                aria-hidden="true"
                preserveAspectRatio="xMidYMid meet"
                viewBox={`${minimapBounds.minX} ${minimapBounds.minY} ${minimapBounds.width} ${minimapBounds.height}`}
              >
                {overviewStrokes.map((stroke) => (
                  <polyline
                    key={stroke.id}
                    className="minimap-stroke"
                    fill="none"
                    points={stroke.points.map((point) => point.join(',')).join(' ')}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {renderedArrows.map((arrow) => (
                  <path
                    key={arrow.id}
                    className={`minimap-arrow ${getArrowRelationClassName(arrow)}`}
                    d={getArrowPath(arrow)}
                    fill="none"
                    strokeDasharray={getArrowRelationClassName(arrow) === 'is-annotation' ? '3 3' : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {renderedScene.notes.map((note) => (
                  <rect
                    key={note.id}
                    className="minimap-note"
                    x={note.x}
                    y={note.y}
                    width={freeformNoteWidth}
                    height={freeformNoteHeight}
                    rx="6"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {renderedStageBlocks.map((stageBlock) => (
                  <rect
                    key={stageBlock.id}
                    className={`minimap-stage ${currentStageBlockId === stageBlock.id ? 'is-current' : ''}`}
                    x={stageBlock.x}
                    y={stageBlock.y}
                    width={stageBlockWidth}
                    height={stageBlockHeight}
                    rx="7"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
            </div>
          </div>
        </section>
      </main>
    </WindowShell>
  );
};
