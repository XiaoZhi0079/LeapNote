import { useRef, useState } from 'react';
import { createId } from '../../domain/ids';
import {
  getBoardSceneForCard,
  getCurrentStageText,
  getStageBlocksForCard,
  getTrackedStagePathText
} from '../../domain/selectors';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
import { WindowShell } from '../shared/WindowShell';
import {
  getConnectableElementRefAtPoint,
  findConnectableElementNearPoint,
  normalizeArrowSemantics,
  pointDistanceToSegment,
  resolveFloatingArrowEndpoints,
  splitStrokeAtPoint
} from './boardGeometry';
import {
  readScene,
  type ArrowEndpoint,
  type BoardTool,
  type FreeformScene,
  type SceneArrow,
  type SceneArrowEndpointRef,
  type SceneHistoryItem,
  type SceneNote,
  type ScenePoint,
  type SceneStroke
} from './boardScene';
import { BoardToolbar } from './BoardToolbar';
import { FreeformNote } from './FreeformNote';
import { StageCardBlockView } from './StageCardBlockView';
import { stageBlockHeight, stageBlockWidth } from './boardElementMetrics';

const virtualCanvasMin = -100000;
const virtualCanvasSize = 200000;
const gridBaseSize = 28;
const connectorColor = '#38bdf8';
const connectorWidth = 2;
const connectorGap = 10;
const connectorAnchorRadius = 4;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
type BoardElementSelection = { kind: 'arrow' | 'stage' | 'note'; id: string };
type ArrowPreviewRelation = 'free' | 'flow' | 'annotation';

const isInteractiveTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(
    target.closest(
      'button, input, textarea, select, .stage-card-block, .freeform-note, .freeform-arrow-hit-target'
    )
  );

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

const getCubicBezierPoint = (start: ScenePoint, first: ScenePoint, second: ScenePoint, end: ScenePoint, t: number): ScenePoint => {
  const inverse = 1 - t;
  return [
    inverse ** 3 * start[0] + 3 * inverse ** 2 * t * first[0] + 3 * inverse * t ** 2 * second[0] + t ** 3 * end[0],
    inverse ** 3 * start[1] + 3 * inverse ** 2 * t * first[1] + 3 * inverse * t ** 2 * second[1] + t ** 3 * end[1]
  ];
};

const getAutomaticArrowPathPoints = (arrow: SceneArrow, start: ScenePoint, end: ScenePoint): ScenePoint[] => {
  const controlPoints = usesSemanticBezierControlPoints(arrow)
    ? getSemanticBezierControlPoints(arrow, start, end)
    : getHorizontalBezierControlPoints(start, end);
  return Array.from({ length: 13 }, (_, index) => getCubicBezierPoint(start, controlPoints.first, controlPoints.second, end, index / 12));
};

export const BoardWindow = ({ cardId }: { cardId: string }) => {
  const {
    state,
    createStageCardBlockAction,
    updateStageCardBlockAction,
    deleteStageCardBlockAction,
    markCurrentStageBlockAction,
    saveBoardSceneAction,
    restoreBoardSnapshotAction
  } = useNoteHelperStore();
  const card = state.cards.find((item) => item.id === cardId);
  const stageBlocks = getStageBlocksForCard(state, cardId);
  const boardScene = getBoardSceneForCard(state, cardId);
  const scene = readScene(boardScene?.sceneJson);
  const latestSceneRef = useRef(scene);
  latestSceneRef.current = scene;
  const currentStage = getCurrentStageText(state, cardId);
  const trackedStagePath = getTrackedStagePathText(state, cardId);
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
  const [penColor, setPenColor] = useState('#0f766e');
  const [penWidth, setPenWidth] = useState(3);
  const [, setDraftVersion] = useState(0);
  const draftStrokeRef = useRef<SceneStroke | null>(null);
  const draftArrowRef = useRef<SceneArrow | null>(null);
  const erasingRef = useRef(false);
  const stageDragRef = useRef<{ stageBlockId: string; offset: ScenePoint; lastPosition: ScenePoint } | null>(null);
  const noteDragRef = useRef<{ noteId: string; offset: ScenePoint; lastPosition: ScenePoint } | null>(null);
  const panDragRef = useRef<{ startClient: ScenePoint; startPan: ScenePoint; lastPan: ScenePoint } | null>(null);
  const arrowEndpointDragRef = useRef<{ arrowId: string; endpoint: ArrowEndpoint; lastArrow: SceneArrow } | null>(null);
  const strokeLayerRef = useRef<SVGSVGElement | null>(null);

  if (!card) return <WindowShell title="画板">未找到卡片</WindowShell>;

  const rerenderDraft = () => setDraftVersion((version) => version + 1);

  const saveScene = (nextScene: FreeformScene) => {
    latestSceneRef.current = nextScene;
    saveBoardSceneAction(cardId, nextScene);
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

  const addStageBlock = () => {
    createStageCardBlockAction(cardId, '', 160 + stageBlocks.length * 260, 160 + stageBlocks.length * 50);
    saveScene(latestSceneRef.current);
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
      notes: latestSceneRef.current.notes.map((note) => (note.id === noteId ? { ...note, text } : note))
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
        previousScene: latestSceneRef.current,
        previousStageBlocks: stageBlocks,
        previousCurrentStageBlockId: card.currentStageBlockId ?? null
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

  const resetView = () => {
    saveScene({ ...latestSceneRef.current, pan: [0, 0], zoom: 1 });
  };

  const getPointerPoint = (event: React.PointerEvent): ScenePoint => {
    const surfaceRect = event.currentTarget.getBoundingClientRect();
    return [
      (event.clientX - surfaceRect.left - pan[0]) / zoom,
      (event.clientY - surfaceRect.top - pan[1]) / zoom
    ];
  };

  const eraseAtPoint = (point: ScenePoint) => {
    const nextStrokes: SceneStroke[] = [];
    let changed = false;
    latestSceneRef.current.strokes.forEach((stroke) => {
      const splitStroke = splitStrokeAtPoint(stroke, point);
      if (!splitStroke) {
        nextStrokes.push(stroke);
        return;
      }
      changed = true;
      nextStrokes.push(...splitStroke);
    });

    const nextArrows = latestSceneRef.current.arrows.filter((arrow) => {
      const normalizedArrow = normalizeArrowSemantics(stageBlocks, latestSceneRef.current.notes, withLegacyStageRelationshipRefs(arrow));
      const resolvedEndpoints = resolveFloatingArrowEndpoints(stageBlocks, latestSceneRef.current.notes, normalizedArrow);
      const arrowStart = resolvedEndpoints?.start ?? arrow.start;
      const arrowEnd = resolvedEndpoints?.end ?? arrow.end;
      const connectorEndpoints = getBufferedConnectorEndpoints(arrowStart, arrowEnd);
      const arrowPoints = getAutomaticArrowPathPoints(normalizedArrow, connectorEndpoints.start, connectorEndpoints.end);
      const eraseRadius = Math.max(16, arrow.width * 3);
      const shouldKeep = arrowPoints.every((arrowPoint, index) => {
        if (index === 0) return true;
        return pointDistanceToSegment(point, arrowPoints[index - 1], arrowPoint) > eraseRadius;
      });
      if (!shouldKeep) changed = true;
      return shouldKeep;
    });

    if (!changed) return;
    saveScene({
      ...latestSceneRef.current,
      strokes: nextStrokes,
      arrows: nextArrows,
      history: latestSceneRef.current.history.filter((item) => {
        if (item.kind === 'note' || item.kind === 'text') return true;
        if (item.kind === 'stroke') return nextStrokes.some((stroke) => stroke.id === item.id);
        return nextArrows.some((arrow) => arrow.id === item.id);
      })
    });
  };

  const undoScene = () => {
    const lastItem = latestSceneRef.current.history.at(-1);
    if (!lastItem) return;
    if (lastItem.kind === 'delete') {
      restoreBoardSnapshotAction(cardId, {
        stageBlocks: lastItem.previousStageBlocks,
        currentStageBlockId: lastItem.previousCurrentStageBlockId,
        sceneJson: lastItem.previousScene
      });
      latestSceneRef.current = lastItem.previousScene;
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

  const beginDrawing = (point: ScenePoint) => {
    draftStrokeRef.current = {
      id: createId('stroke'),
      points: [point],
      color: penColor,
      width: penWidth
    };
    rerenderDraft();
  };

  const moveDrawing = (point: ScenePoint) => {
    if (!draftStrokeRef.current) return;
    draftStrokeRef.current = {
      ...draftStrokeRef.current,
      points: [...draftStrokeRef.current.points, point]
    };
    rerenderDraft();
  };

  const finishDrawing = () => {
    const stroke = draftStrokeRef.current;
    draftStrokeRef.current = null;
    if (!stroke || stroke.points.length < 2) {
      rerenderDraft();
      return;
    }
    saveScene(
      appendHistory(
        {
          ...latestSceneRef.current,
          strokes: [...latestSceneRef.current.strokes, stroke]
        },
        { kind: 'stroke', id: stroke.id }
      )
    );
    rerenderDraft();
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
    eraseAtPoint(point);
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
    if (isInteractiveTarget(event.target)) return;
    const point = getPointerPoint(event);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (activeTool === 'select') {
      setSelectedElement(null);
      beginPanDrag(event);
    }
    if (activeTool === 'draw') beginDrawing(point);
    if (activeTool === 'erase') beginErase(point);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const point = getPointerPoint(event);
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
    if (draftStrokeRef.current) moveDrawing(point);
    if (draftArrowRef.current) moveArrow(point);
    if (activeTool === 'erase' && erasingRef.current) eraseAtPoint(point);
  };

  const handlePointerUp = () => {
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
    if (draftStrokeRef.current) finishDrawing();
    if (draftArrowRef.current) finishArrow();
    erasingRef.current = false;
  };

  const handleWheel = (event: React.WheelEvent<HTMLElement>) => {
    event.preventDefault();
    if (event.deltaY === 0) return;
    updateZoom(latestSceneRef.current.zoom + (event.deltaY < 0 ? 0.1 : -0.1));
  };

  const renderedStrokes = draftStrokeRef.current ? [...renderedScene.strokes, draftStrokeRef.current] : renderedScene.strokes;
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
  const getArrowConnectorEndpoints = (arrow: SceneArrow) => getBufferedConnectorEndpoints(arrow.start, arrow.end);
  const getArrowPath = (arrow: SceneArrow) => {
    const endpoints = getArrowConnectorEndpoints(arrow);
    return getAutomaticArrowPath(arrow, endpoints.start, endpoints.end);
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
    <WindowShell title={`画板 — ${card.title}`} className="board-window">
      <main className="board-body freeform-board-body">
        <BoardToolbar
          activeTool={activeTool}
          sceneHistory={scene.history}
          penColor={penColor}
          penWidth={penWidth}
          zoom={zoom}
          hasSelection={Boolean(selectedElement)}
          onToolChange={setActiveTool}
          onUndo={undoScene}
          onDeleteSelection={() => deleteBoardElement()}
          onPenColorChange={setPenColor}
          onPenWidthChange={setPenWidth}
          onAddNote={addNote}
          onAddStage={addStageBlock}
          onZoomChange={updateZoom}
          onResetView={resetView}
        />
        <section
          className={`freeform-canvas tool-${activeTool}`}
          aria-label="自由白板画布"
          style={canvasStyle}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
        >
          <div className="board-card-anchor">
            <strong>{card.goal}</strong>
            <span>当前阶段：{currentStage}</span>
            {trackedStagePath && <span>追踪链路：{trackedStagePath}</span>}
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
                  className={`freeform-arrow ${selectedElement?.kind === 'arrow' && selectedElement.id === arrow.id ? 'is-selected' : ''}`}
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
                    stroke={connectorColor}
                    strokeLinecap="round"
                    strokeLinejoin="round"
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
                    fill={connectorColor}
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
                    fill={connectorColor}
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
                onDragStart={(noteId, event) => beginNoteDrag(event, noteId)}
                onArrowStart={(noteId, event) => beginArrowFromElement(event, { kind: 'note', id: noteId, side: 'right' })}
              />
            ))}
            {renderedStageBlocks.map((stageBlock) => (
              <StageCardBlockView
                key={stageBlock.id}
                stageBlock={stageBlock}
                isCurrent={card.currentStageBlockId === stageBlock.id}
                isArrowToolActive={activeTool === 'arrow'}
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
        </section>
      </main>
    </WindowShell>
  );
};
