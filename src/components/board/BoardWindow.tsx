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
  getStageConnectorPoint as getStageBlockConnectorPoint,
  pointDistanceToSegment,
  resolveArrowEndpointRef,
  splitStrokeAtPoint,
  withStageConnections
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

const worldWidth = 1800;
const worldHeight = 1200;
const stageBlockWidth = 210;
const stageBlockHeight = 150;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
type BoardElementSelection = { kind: 'arrow' | 'stage' | 'note'; id: string };

const isInteractiveTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(
    target.closest(
      'button, input, textarea, select, .stage-card-block, .freeform-note, .arrow-endpoint-handle'
    )
  );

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
  const zoom = scene.zoom;
  const pan = scene.pan;
  const [penColor, setPenColor] = useState('#0f766e');
  const [penWidth, setPenWidth] = useState(3);
  const [, setDraftVersion] = useState(0);
  const draftStrokeRef = useRef<SceneStroke | null>(null);
  const draftArrowRef = useRef<SceneArrow | null>(null);
  const erasingRef = useRef(false);
  const stageDragRef = useRef<{ stageBlockId: string; offset: ScenePoint } | null>(null);
  const noteDragRef = useRef<{ noteId: string; offset: ScenePoint } | null>(null);
  const panDragRef = useRef<{ startClient: ScenePoint; startPan: ScenePoint } | null>(null);
  const endpointDragRef = useRef<{ arrowId: string; endpoint: ArrowEndpoint } | null>(null);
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
    (kind === 'stage' && (arrow.sourceStageBlockId === id || arrow.targetStageBlockId === id));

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

  const getPointerPoint = (event: React.PointerEvent): ScenePoint => {
    const strokeRect = strokeLayerRef.current?.getBoundingClientRect();
    if (strokeRect && strokeRect.width > 0 && strokeRect.height > 0) {
      return [
        ((event.clientX - strokeRect.left) / strokeRect.width) * worldWidth,
        ((event.clientY - strokeRect.top) / strokeRect.height) * worldHeight
      ];
    }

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
      const shouldKeep = pointDistanceToSegment(point, arrow.start, arrow.end) > Math.max(16, arrow.width * 3);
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

  const getConnectorPoint = (ref: SceneArrowEndpointRef): ScenePoint | null => {
    return resolveArrowEndpointRef(stageBlocks, latestSceneRef.current.notes, ref);
  };

  const beginArrowFromRef = (event: React.PointerEvent<HTMLButtonElement>, ref: SceneArrowEndpointRef) => {
    if (activeTool !== 'arrow') return;
    event.stopPropagation();
    const point = getConnectorPoint(ref);
    if (!point) return;
    beginArrow(point, ref);
  };

  const finishArrowAtRef = (event: React.PointerEvent<HTMLButtonElement>, ref: SceneArrowEndpointRef) => {
    if (activeTool !== 'arrow' || !draftArrowRef.current) return;
    event.stopPropagation();
    const point = getConnectorPoint(ref);
    if (!point) return;
    draftArrowRef.current = { ...draftArrowRef.current, end: point, targetRef: ref };
    finishArrow();
  };

  const moveArrow = (point: ScenePoint) => {
    if (!draftArrowRef.current) return;
    draftArrowRef.current = { ...draftArrowRef.current, end: point };
    rerenderDraft();
  };

  const finishArrow = () => {
    const draftArrow = draftArrowRef.current;
    draftArrowRef.current = null;
    if (!draftArrow || Math.hypot(draftArrow.end[0] - draftArrow.start[0], draftArrow.end[1] - draftArrow.start[1]) < 8) {
      rerenderDraft();
      return;
    }
    const arrow = withStageConnections(stageBlocks, draftArrow);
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

  const getWorldPointFromElementEvent = (event: React.PointerEvent<HTMLElement>): ScenePoint | null => {
    const surface = event.currentTarget.closest('.freeform-canvas') as HTMLElement | null;
    const strokeRect = strokeLayerRef.current?.getBoundingClientRect();
    const rect = strokeRect && strokeRect.width > 0 && strokeRect.height > 0 ? strokeRect : surface?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    if (rect === strokeRect) {
      return [((event.clientX - rect.left) / rect.width) * worldWidth, ((event.clientY - rect.top) / rect.height) * worldHeight];
    }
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
      offset: [point[0] - stageBlock.x, point[1] - stageBlock.y]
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
      offset: [point[0] - note.x, point[1] - note.y]
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const beginArrowEndpointDrag = (event: React.PointerEvent<SVGCircleElement>, arrowId: string, endpoint: ArrowEndpoint) => {
    event.stopPropagation();
    endpointDragRef.current = { arrowId, endpoint };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const moveArrowEndpoint = (point: ScenePoint) => {
    const endpointDrag = endpointDragRef.current;
    if (!endpointDrag) return;
    saveScene({
      ...latestSceneRef.current,
      arrows: latestSceneRef.current.arrows.map((arrow) => {
        if (arrow.id !== endpointDrag.arrowId) return arrow;
        const nextArrow = {
          ...arrow,
          [endpointDrag.endpoint]: point,
          ...(endpointDrag.endpoint === 'start' ? { sourceRef: undefined } : { targetRef: undefined })
        };
        return withStageConnections(stageBlocks, nextArrow);
      })
    });
  };

  const finishArrowEndpoint = () => {
    endpointDragRef.current = null;
  };

  const moveStageBlock = (point: ScenePoint) => {
    const stageDrag = stageDragRef.current;
    if (!stageDrag) return;
    updateStageCardBlockAction(stageDrag.stageBlockId, {
      x: Math.round(point[0] - stageDrag.offset[0]),
      y: Math.round(point[1] - stageDrag.offset[1])
    });
  };

  const finishStageBlockDrag = () => {
    stageDragRef.current = null;
  };

  const moveNote = (point: ScenePoint) => {
    const noteDrag = noteDragRef.current;
    if (!noteDrag) return;
    saveScene({
      ...latestSceneRef.current,
      notes: latestSceneRef.current.notes.map((note) =>
        note.id === noteDrag.noteId
          ? {
              ...note,
              x: Math.round(point[0] - noteDrag.offset[0]),
              y: Math.round(point[1] - noteDrag.offset[1])
            }
          : note
      )
    });
  };

  const finishNoteDrag = () => {
    noteDragRef.current = null;
  };

  const beginPanDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (activeTool !== 'select') return;
    panDragRef.current = {
      startClient: [event.clientX, event.clientY],
      startPan: latestSceneRef.current.pan
    };
  };

  const movePan = (event: React.PointerEvent<HTMLElement>) => {
    const panDrag = panDragRef.current;
    if (!panDrag) return;
    saveScene({
      ...latestSceneRef.current,
      pan: [
        Math.round(panDrag.startPan[0] + event.clientX - panDrag.startClient[0]),
        Math.round(panDrag.startPan[1] + event.clientY - panDrag.startClient[1])
      ]
    });
  };

  const finishPanDrag = () => {
    panDragRef.current = null;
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
    if (endpointDragRef.current) {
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
    if (endpointDragRef.current) {
      finishArrowEndpoint();
      return;
    }
    if (draftStrokeRef.current) finishDrawing();
    if (draftArrowRef.current) finishArrow();
    erasingRef.current = false;
  };

  const renderedStrokes = draftStrokeRef.current ? [...scene.strokes, draftStrokeRef.current] : scene.strokes;
  const stageBlockById = new Map(stageBlocks.map((stageBlock) => [stageBlock.id, stageBlock]));
  const linkedStageBlockIds = new Set(
    scene.arrows.flatMap((arrow) =>
      arrow.sourceStageBlockId && arrow.targetStageBlockId ? [arrow.sourceStageBlockId, arrow.targetStageBlockId] : []
    )
  );
  const getRelationshipEndpoints = (arrow: SceneArrow): { start: ScenePoint; end: ScenePoint } | null => {
    if (!arrow.sourceStageBlockId || !arrow.targetStageBlockId) return null;
    const source = stageBlockById.get(arrow.sourceStageBlockId);
    const target = stageBlockById.get(arrow.targetStageBlockId);
    if (!source || !target) return null;
    const sourceCenter: ScenePoint = [source.x + stageBlockWidth / 2, source.y + stageBlockHeight / 2];
    const targetCenter: ScenePoint = [target.x + stageBlockWidth / 2, target.y + stageBlockHeight / 2];
    const dx = targetCenter[0] - sourceCenter[0];
    const dy = targetCenter[1] - sourceCenter[1];
    if (Math.abs(dx) >= Math.abs(dy)) {
      return {
        start: getStageBlockConnectorPoint(source, dx >= 0 ? 'right' : 'left'),
        end: getStageBlockConnectorPoint(target, dx >= 0 ? 'left' : 'right')
      };
    }
    return {
      start: [sourceCenter[0], dy >= 0 ? source.y + stageBlockHeight : source.y],
      end: [targetCenter[0], dy >= 0 ? target.y : target.y + stageBlockHeight]
    };
  };
  const renderArrow = (arrow: SceneArrow): SceneArrow => {
    const sourcePoint = arrow.sourceRef ? getConnectorPoint(arrow.sourceRef) : null;
    const targetPoint = arrow.targetRef ? getConnectorPoint(arrow.targetRef) : null;
    if (sourcePoint || targetPoint) return { ...arrow, start: sourcePoint ?? arrow.start, end: targetPoint ?? arrow.end };
    const endpoints = getRelationshipEndpoints(arrow);
    if (!endpoints) return arrow;
    return { ...arrow, ...endpoints };
  };
  const renderedArrows = (draftArrowRef.current ? [...scene.arrows, draftArrowRef.current] : scene.arrows).map(renderArrow);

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
        />
        <section
          className={`freeform-canvas tool-${activeTool}`}
          aria-label="自由白板画布"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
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
              viewBox={`0 0 ${worldWidth} ${worldHeight}`}
            >
              <defs>
                <marker id="freeform-arrow-head" markerHeight="8" markerWidth="8" orient="auto" refX="7" refY="4">
                  <path d="M0,0 L8,4 L0,8 z" fill="#0f766e" />
                </marker>
              </defs>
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
                  <line
                    aria-label="选择箭头"
                    className="freeform-arrow-hit-target"
                    pointerEvents={activeTool === 'select' ? 'stroke' : 'none'}
                    stroke="transparent"
                    strokeLinecap="round"
                    strokeWidth={Math.max(16, arrow.width + 12)}
                    x1={arrow.start[0]}
                    x2={arrow.end[0]}
                    y1={arrow.start[1]}
                    y2={arrow.end[1]}
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedElement({ kind: 'arrow', id: arrow.id });
                    }}
                  />
                  <line
                    markerEnd="url(#freeform-arrow-head)"
                    stroke={arrow.color}
                    strokeLinecap="round"
                    strokeWidth={arrow.width}
                    x1={arrow.start[0]}
                    x2={arrow.end[0]}
                    y1={arrow.start[1]}
                    y2={arrow.end[1]}
                  />
                  <circle
                    aria-label="调整箭头起点"
                    className="arrow-endpoint-handle"
                    cx={arrow.start[0]}
                    cy={arrow.start[1]}
                    r="7"
                    onPointerDown={(event) => beginArrowEndpointDrag(event, arrow.id, 'start')}
                  />
                  <circle
                    aria-label="调整箭头终点"
                    className="arrow-endpoint-handle"
                    cx={arrow.end[0]}
                    cy={arrow.end[1]}
                    r="7"
                    onPointerDown={(event) => beginArrowEndpointDrag(event, arrow.id, 'end')}
                  />
                </g>
              ))}
            </svg>
            {scene.notes.map((note) => (
              <FreeformNote
                key={note.id}
                note={note}
                isArrowToolActive={activeTool === 'arrow'}
                isSelected={selectedElement?.kind === 'note' && selectedElement.id === note.id}
                onSelect={(noteId) => setSelectedElement({ kind: 'note', id: noteId })}
                onChange={updateNote}
                onDragStart={(noteId, event) => beginNoteDrag(event, noteId)}
                onConnectorPointerDown={(noteId, side, event) => beginArrowFromRef(event, { kind: 'note', id: noteId, side })}
                onConnectorPointerUp={(noteId, side, event) => finishArrowAtRef(event, { kind: 'note', id: noteId, side })}
              />
            ))}
            {stageBlocks.map((stageBlock) => (
              <StageCardBlockView
                key={stageBlock.id}
                stageBlock={stageBlock}
                isCurrent={card.currentStageBlockId === stageBlock.id}
                isArrowToolActive={activeTool === 'arrow'}
                isLinked={linkedStageBlockIds.has(stageBlock.id)}
                isSelected={selectedElement?.kind === 'stage' && selectedElement.id === stageBlock.id}
                onSelect={(stageBlockId) => setSelectedElement({ kind: 'stage', id: stageBlockId })}
                onUpdate={updateStageCardBlockAction}
                onDragStart={(stageBlockId, event) => beginStageDrag(event, stageBlockId)}
                onConnectorPointerDown={(stageBlockId, side, event) =>
                  beginArrowFromRef(event, { kind: 'stage', id: stageBlockId, side })
                }
                onConnectorPointerUp={(stageBlockId, side, event) =>
                  finishArrowAtRef(event, { kind: 'stage', id: stageBlockId, side })
                }
                onMarkCurrent={(stageBlockId) => markCurrentStageBlockAction(cardId, stageBlockId)}
              />
            ))}
          </div>
        </section>
      </main>
    </WindowShell>
  );
};
