import type { StageCardBlock } from '../../domain/types';
import { createId } from '../../domain/ids';
import type { SceneArrow, SceneArrowEndpointRef, SceneNote, ScenePoint, SceneStroke } from './boardScene';

const stageBlockWidth = 210;
const stageBlockHeight = 150;
const noteWidth = 170;
const noteHeight = 104;

export const findStageBlockAtPoint = (stageBlocks: StageCardBlock[], point: ScenePoint): StageCardBlock | undefined =>
  stageBlocks.find(
    (stageBlock) =>
      point[0] >= stageBlock.x &&
      point[0] <= stageBlock.x + stageBlockWidth &&
      point[1] >= stageBlock.y &&
      point[1] <= stageBlock.y + stageBlockHeight
  );

export const getStageConnectorPoint = (stageBlock: StageCardBlock, side: SceneArrowEndpointRef['side']): ScenePoint => [
  side === 'left' ? stageBlock.x : stageBlock.x + stageBlockWidth,
  stageBlock.y + stageBlockHeight / 2
];

export const getNoteConnectorPoint = (note: SceneNote, side: SceneArrowEndpointRef['side']): ScenePoint => [
  side === 'left' ? note.x : note.x + noteWidth,
  note.y + noteHeight / 2
];

export const resolveArrowEndpointRef = (
  stageBlocks: StageCardBlock[],
  notes: SceneNote[],
  ref: SceneArrowEndpointRef
): ScenePoint | null => {
  if (ref.kind === 'stage') {
    const stageBlock = stageBlocks.find((item) => item.id === ref.id);
    return stageBlock ? getStageConnectorPoint(stageBlock, ref.side) : null;
  }
  const note = notes.find((item) => item.id === ref.id);
  return note ? getNoteConnectorPoint(note, ref.side) : null;
};

export const withStageConnections = (stageBlocks: StageCardBlock[], arrow: SceneArrow): SceneArrow => {
  if (arrow.sourceRef || arrow.targetRef) {
    const isTrackedStageArrow = arrow.sourceRef?.kind === 'stage' && arrow.targetRef?.kind === 'stage';
    return {
      ...arrow,
      tracked: isTrackedStageArrow,
      sourceStageBlockId: isTrackedStageArrow ? arrow.sourceRef?.id : undefined,
      targetStageBlockId: isTrackedStageArrow ? arrow.targetRef?.id : undefined
    };
  }
  const sourceStage = findStageBlockAtPoint(stageBlocks, arrow.start);
  const targetStage = findStageBlockAtPoint(stageBlocks, arrow.end);
  const isTrackedStageArrow = Boolean(sourceStage && targetStage);
  return {
    ...arrow,
    tracked: isTrackedStageArrow,
    sourceStageBlockId: isTrackedStageArrow ? sourceStage?.id : undefined,
    targetStageBlockId: isTrackedStageArrow ? targetStage?.id : undefined
  };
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
