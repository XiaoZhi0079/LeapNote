import type { StageCardBlock } from '../../domain/types';
import { createId } from '../../domain/ids';
import type { SceneArrow, SceneArrowEndpointRef, SceneNote, ScenePoint, SceneStroke } from './boardScene';
import { freeformNoteHeight, freeformNoteWidth, stageBlockHeight, stageBlockWidth } from './boardElementMetrics';

const connectionSnapRadius = 34;

type ElementKind = SceneArrowEndpointRef['kind'];
type ConnectorSide = SceneArrowEndpointRef['side'];
type HorizontalConnectorSide = Extract<SceneArrowEndpointRef['side'], 'left' | 'right'>;
type ElementBounds = {
  kind: ElementKind;
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isFirstOfKind: boolean;
};
type ConnectableElementHit = {
  ref: SceneArrowEndpointRef;
  distance: number;
};

const getStageBounds = (stageBlock: StageCardBlock, index = 0): ElementBounds => ({
  kind: 'stage',
  id: stageBlock.id,
  x: stageBlock.x,
  y: stageBlock.y,
  width: stageBlockWidth,
  height: stageBlockHeight,
  isFirstOfKind: index === 0
});

const getNoteBounds = (note: SceneNote, index = 0): ElementBounds => ({
  kind: 'note',
  id: note.id,
  x: note.x,
  y: note.y,
  width: freeformNoteWidth,
  height: freeformNoteHeight,
  isFirstOfKind: index === 0
});

const getElementBounds = (
  stageBlocks: StageCardBlock[],
  notes: SceneNote[],
  ref: Pick<SceneArrowEndpointRef, 'kind' | 'id'>
): ElementBounds | null => {
  if (ref.kind === 'stage') {
    const stageIndex = stageBlocks.findIndex((item) => item.id === ref.id);
    return stageIndex >= 0 ? getStageBounds(stageBlocks[stageIndex], stageIndex) : null;
  }
  const noteIndex = notes.findIndex((item) => item.id === ref.id);
  return noteIndex >= 0 ? getNoteBounds(notes[noteIndex], noteIndex) : null;
};

const boundsCenter = (bounds: ElementBounds): ScenePoint => [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];

const distanceToBounds = (point: ScenePoint, bounds: ElementBounds) => {
  const nearestX = Math.max(bounds.x, Math.min(point[0], bounds.x + bounds.width));
  const nearestY = Math.max(bounds.y, Math.min(point[1], bounds.y + bounds.height));
  return Math.hypot(point[0] - nearestX, point[1] - nearestY);
};

const horizontalSideTowardPoint = (bounds: ElementBounds, point: ScenePoint): HorizontalConnectorSide => {
  const center = boundsCenter(bounds);
  const dx = point[0] - center[0];
  return dx > 0 ? 'right' : 'left';
};

const sideTowardPoint = (bounds: ElementBounds, point: ScenePoint): ConnectorSide => {
  if (bounds.kind === 'stage') {
    if (bounds.isFirstOfKind) return 'right';
    return horizontalSideTowardPoint(bounds, point);
  }
  const center = boundsCenter(bounds);
  const dx = point[0] - center[0];
  const dy = point[1] - center[1];
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'bottom' : 'top';
};

const normalizeStageSide = (
  bounds: ElementBounds,
  fallbackPoint: ScenePoint
): HorizontalConnectorSide => {
  if (bounds.isFirstOfKind) return 'right';
  return horizontalSideTowardPoint(bounds, fallbackPoint);
};

const normalizeConnectorSide = (
  bounds: ElementBounds,
  side: SceneArrowEndpointRef['side'] | undefined,
  fallbackPoint: ScenePoint
): ConnectorSide => {
  if (bounds.kind === 'stage') {
    if (side === 'bottom') return 'bottom';
    if (side === 'left' || side === 'right') return side;
    return normalizeStageSide(bounds, fallbackPoint);
  }
  return side ?? sideTowardPoint(bounds, fallbackPoint);
};

const pointOnBoundsSide = (bounds: ElementBounds, side: ConnectorSide): ScenePoint => {
  if (side === 'left') return [bounds.x, bounds.y + bounds.height / 2];
  if (side === 'right') return [bounds.x + bounds.width, bounds.y + bounds.height / 2];
  if (side === 'top') return [bounds.x + bounds.width / 2, bounds.y];
  return [bounds.x + bounds.width / 2, bounds.y + bounds.height];
};

type ArrowEndpointKey = 'sourceRef' | 'targetRef';

const endpointPoint = (arrow: SceneArrow, key: ArrowEndpointKey): ScenePoint =>
  key === 'sourceRef' ? arrow.start : arrow.end;

const oppositeEndpointPoint = (arrow: SceneArrow, key: ArrowEndpointKey): ScenePoint =>
  key === 'sourceRef' ? arrow.end : arrow.start;

const getRefBounds = (
  stageBlocks: StageCardBlock[],
  notes: SceneNote[],
  ref: SceneArrowEndpointRef | undefined
) => (ref ? getElementBounds(stageBlocks, notes, ref) : null);

const closestNoteSideToPoint = (noteBounds: ElementBounds, point: ScenePoint): ConnectorSide =>
  sideTowardPoint(noteBounds, point);

const stageSideFromDrag = (from: ScenePoint, to: ScenePoint): ConnectorSide => {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  if (Math.abs(dy) > Math.abs(dx) && dy > 0) return 'bottom';
  if (Math.abs(dx) > 0) return dx > 0 ? 'right' : 'left';
  return 'right';
};

const clearTrackedFields = (arrow: SceneArrow): SceneArrow => ({
  ...arrow,
  tracked: false,
  sourceStageBlockId: undefined,
  targetStageBlockId: undefined
});

export const normalizeArrowSemantics = (
  stageBlocks: StageCardBlock[],
  notes: SceneNote[],
  arrow: SceneArrow
): SceneArrow => {
  const sourceBounds = getRefBounds(stageBlocks, notes, arrow.sourceRef);
  const targetBounds = getRefBounds(stageBlocks, notes, arrow.targetRef);

  if (sourceBounds && targetBounds && sourceBounds.kind === 'stage' && targetBounds.kind === 'stage') {
    return {
      ...arrow,
      tracked: true,
      sourceRef: { kind: 'stage', id: sourceBounds.id, side: 'right' },
      targetRef: { kind: 'stage', id: targetBounds.id, side: 'left' },
      sourceStageBlockId: sourceBounds.id,
      targetStageBlockId: targetBounds.id
    };
  }

  if (sourceBounds && targetBounds && sourceBounds.kind === 'stage' && targetBounds.kind === 'note') {
    const stageBottom = pointOnBoundsSide(sourceBounds, 'bottom');
    return clearTrackedFields({
      ...arrow,
      sourceRef: { kind: 'stage', id: sourceBounds.id, side: 'bottom' },
      targetRef: {
        kind: 'note',
        id: targetBounds.id,
        side: normalizeConnectorSide(targetBounds, arrow.targetRef?.side, stageBottom)
      }
    });
  }

  if (sourceBounds && targetBounds && sourceBounds.kind === 'note' && targetBounds.kind === 'stage') {
    const stageBottom = pointOnBoundsSide(targetBounds, 'bottom');
    return clearTrackedFields({
      ...arrow,
      sourceRef: {
        kind: 'note',
        id: sourceBounds.id,
        side: normalizeConnectorSide(sourceBounds, arrow.sourceRef?.side, stageBottom)
      },
      targetRef: { kind: 'stage', id: targetBounds.id, side: 'bottom' }
    });
  }

  if (sourceBounds && targetBounds) {
    return clearTrackedFields({
      ...arrow,
      sourceRef: {
        kind: sourceBounds.kind,
        id: sourceBounds.id,
        side: normalizeConnectorSide(sourceBounds, arrow.sourceRef?.side, boundsCenter(targetBounds))
      },
      targetRef: {
        kind: targetBounds.kind,
        id: targetBounds.id,
        side: normalizeConnectorSide(targetBounds, arrow.targetRef?.side, boundsCenter(sourceBounds))
      }
    });
  }

  if (sourceBounds && arrow.sourceRef) {
    return clearTrackedFields({
      ...arrow,
      sourceRef: {
        kind: sourceBounds.kind,
        id: sourceBounds.id,
        side:
          sourceBounds.kind === 'stage'
            ? stageSideFromDrag(endpointPoint(arrow, 'sourceRef'), oppositeEndpointPoint(arrow, 'sourceRef'))
            : normalizeConnectorSide(sourceBounds, arrow.sourceRef.side, arrow.end)
      },
      targetRef: undefined
    });
  }

  if (targetBounds && arrow.targetRef) {
    return clearTrackedFields({
      ...arrow,
      sourceRef: undefined,
      targetRef: {
        kind: targetBounds.kind,
        id: targetBounds.id,
        side:
          targetBounds.kind === 'stage'
            ? stageSideFromDrag(oppositeEndpointPoint(arrow, 'targetRef'), endpointPoint(arrow, 'targetRef'))
            : normalizeConnectorSide(targetBounds, arrow.targetRef.side, arrow.start)
      }
    });
  }

  return clearTrackedFields({
    ...arrow,
    sourceRef: undefined,
    targetRef: undefined
  });
};

export const getConnectableElementRefAtPoint = (
  stageBlocks: StageCardBlock[],
  notes: SceneNote[],
  ref: Pick<SceneArrowEndpointRef, 'kind' | 'id'>,
  point: ScenePoint
): SceneArrowEndpointRef | null => {
  const bounds = getElementBounds(stageBlocks, notes, ref);
  if (!bounds) return null;
  return {
    kind: bounds.kind,
    id: bounds.id,
    side: sideTowardPoint(bounds, point)
  };
};

export const findStageBlockAtPoint = (stageBlocks: StageCardBlock[], point: ScenePoint): StageCardBlock | undefined =>
  stageBlocks.find(
    (stageBlock) =>
      point[0] >= stageBlock.x &&
      point[0] <= stageBlock.x + stageBlockWidth &&
      point[1] >= stageBlock.y &&
      point[1] <= stageBlock.y + stageBlockHeight
  );

export const findConnectableElementNearPoint = (
  stageBlocks: StageCardBlock[],
  notes: SceneNote[],
  point: ScenePoint,
  excludedRef?: Pick<SceneArrowEndpointRef, 'kind' | 'id'>
): ConnectableElementHit | null => {
  const candidates = [
    ...stageBlocks.map(getStageBounds),
    ...notes.map(getNoteBounds)
  ].filter((bounds) => bounds.kind !== excludedRef?.kind || bounds.id !== excludedRef.id);

  return candidates.reduce<ConnectableElementHit | null>((best, bounds) => {
    const distance = distanceToBounds(point, bounds);
    if (distance > connectionSnapRadius) return best;
    if (best && best.distance <= distance) return best;
    return {
      ref: {
        kind: bounds.kind,
        id: bounds.id,
        side: sideTowardPoint(bounds, point)
      },
      distance
    };
  }, null);
};

export const getStageConnectorPoint = (stageBlock: StageCardBlock, side: SceneArrowEndpointRef['side']): ScenePoint => {
  const bounds = getStageBounds(stageBlock);
  return pointOnBoundsSide(bounds, normalizeConnectorSide(bounds, side, boundsCenter(bounds)));
};

export const getNoteConnectorPoint = (note: SceneNote, side: SceneArrowEndpointRef['side']): ScenePoint => {
  const bounds = getNoteBounds(note);
  return pointOnBoundsSide(bounds, normalizeConnectorSide(bounds, side, boundsCenter(bounds)));
};

export const resolveArrowEndpointRef = (
  stageBlocks: StageCardBlock[],
  notes: SceneNote[],
  ref: SceneArrowEndpointRef
): ScenePoint | null => {
  if (ref.kind === 'stage') {
    const bounds = getElementBounds(stageBlocks, notes, ref);
    return bounds ? pointOnBoundsSide(bounds, normalizeConnectorSide(bounds, ref.side, boundsCenter(bounds))) : null;
  }
  const bounds = getElementBounds(stageBlocks, notes, ref);
  return bounds ? pointOnBoundsSide(bounds, normalizeConnectorSide(bounds, ref.side, boundsCenter(bounds))) : null;
};

export const resolveFloatingArrowEndpoints = (
  stageBlocks: StageCardBlock[],
  notes: SceneNote[],
  arrow: SceneArrow
): { start: ScenePoint; end: ScenePoint } | null => {
  const normalizedArrow = normalizeArrowSemantics(stageBlocks, notes, arrow);
  const sourceBounds = getRefBounds(stageBlocks, notes, normalizedArrow.sourceRef);
  const targetBounds = getRefBounds(stageBlocks, notes, normalizedArrow.targetRef);

  if (sourceBounds && targetBounds) {
    if (sourceBounds.kind === 'stage' && targetBounds.kind === 'stage' && normalizedArrow.tracked) {
      return {
        start: pointOnBoundsSide(sourceBounds, 'right'),
        end: pointOnBoundsSide(targetBounds, 'left')
      };
    }
    const sourceCenter = boundsCenter(sourceBounds);
    const targetCenter = boundsCenter(targetBounds);
    return {
      start: pointOnBoundsSide(
        sourceBounds,
        normalizeConnectorSide(sourceBounds, normalizedArrow.sourceRef?.side, targetCenter)
      ),
      end: pointOnBoundsSide(targetBounds, normalizeConnectorSide(targetBounds, normalizedArrow.targetRef?.side, sourceCenter))
    };
  }

  if (sourceBounds) {
    return {
      start: pointOnBoundsSide(sourceBounds, normalizeConnectorSide(sourceBounds, normalizedArrow.sourceRef?.side, normalizedArrow.end)),
      end: normalizedArrow.end
    };
  }

  if (targetBounds) {
    return {
      start: normalizedArrow.start,
      end: pointOnBoundsSide(targetBounds, normalizeConnectorSide(targetBounds, normalizedArrow.targetRef?.side, normalizedArrow.start))
    };
  }

  return null;
};

export const withStageConnections = (stageBlocks: StageCardBlock[], arrow: SceneArrow): SceneArrow => {
  const sourceStage = arrow.sourceRef ? undefined : findStageBlockAtPoint(stageBlocks, arrow.start);
  const targetStage = arrow.targetRef ? undefined : findStageBlockAtPoint(stageBlocks, arrow.end);
  const nextArrow: SceneArrow = {
    ...arrow,
    sourceRef: arrow.sourceRef ?? (sourceStage ? { kind: 'stage', id: sourceStage.id, side: 'right' } : undefined),
    targetRef: arrow.targetRef ?? (targetStage ? { kind: 'stage', id: targetStage.id, side: 'left' } : undefined)
  };

  if (nextArrow.sourceRef?.kind === 'note' || nextArrow.targetRef?.kind === 'note') {
    return clearTrackedFields(nextArrow);
  }

  return normalizeArrowSemantics(stageBlocks, [], nextArrow);
};

export const pointDistanceToSegment = (point: ScenePoint, start: ScenePoint, end: ScenePoint) => {
  const segmentX = end[0] - start[0];
  const segmentY = end[1] - start[1];
  const lengthSquared = segmentX * segmentX + segmentY * segmentY;
  if (lengthSquared === 0) return Math.hypot(point[0] - start[0], point[1] - start[1]);
  const t = Math.max(0, Math.min(1, ((point[0] - start[0]) * segmentX + (point[1] - start[1]) * segmentY) / lengthSquared));
  return Math.hypot(point[0] - (start[0] + t * segmentX), point[1] - (start[1] + t * segmentY));
};

export const splitStrokeAtPoint = (stroke: SceneStroke, point: ScenePoint): SceneStroke[] | null => {
  const eraseRadius = Math.max(16, stroke.width * 3);
  const nextSegments: ScenePoint[][] = [];
  let currentSegment: ScenePoint[] = [];
  const touchedPointIndexes = new Set(
    stroke.points
      .map((strokePoint, index) => ({
        index,
        touched: Math.hypot(strokePoint[0] - point[0], strokePoint[1] - point[1]) <= eraseRadius
      }))
      .filter((item) => item.touched)
      .map((item) => item.index)
  );

  if (touchedPointIndexes.size > 0) {
    stroke.points.forEach((strokePoint, index) => {
      if (touchedPointIndexes.has(index)) {
        if (currentSegment.length > 0) {
          nextSegments.push(currentSegment);
          currentSegment = [];
        }
        return;
      }
      currentSegment.push(strokePoint);
    });
    if (currentSegment.length > 0) nextSegments.push(currentSegment);
    return nextSegments
      .filter((segment) => segment.length > 1)
      .map((segment, index) => ({
        ...stroke,
        id: index === 0 ? stroke.id : createId('stroke'),
        points: segment
      }));
  }

  let touchedSegment = false;
  stroke.points.forEach((strokePoint, index) => {
    const nextPoint = stroke.points[index + 1];
    currentSegment.push(strokePoint);
    if (nextPoint && pointDistanceToSegment(point, strokePoint, nextPoint) <= eraseRadius) {
      touchedSegment = true;
      if (currentSegment.length > 0) {
        nextSegments.push(currentSegment);
        currentSegment = [];
      }
    }
  });

  if (currentSegment.length > 0) nextSegments.push(currentSegment);
  if (!touchedSegment) return null;

  return nextSegments
    .filter((segment) => segment.length > 1)
    .map((segment, index) => ({
      ...stroke,
      id: index === 0 ? stroke.id : createId('stroke'),
      points: segment
    }));
};
