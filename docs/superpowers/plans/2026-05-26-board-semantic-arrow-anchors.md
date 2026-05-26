# Board Semantic Arrow Anchors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement semantic board arrow anchoring so stage-to-stage arrows remain workflow links while stage-to-note arrows attach from the stage bottom with smooth preview, save, reconnect, and render behavior.

**Architecture:** Put relation detection in `src/components/board/boardGeometry.ts` as a pure semantic normalization layer, then make `BoardWindow` use that same function for draft preview, final save, endpoint reconnect, and render fallback. Keep visual feedback lightweight by passing relation/anchor state into existing `StageCardBlockView` and `FreeformNote` components without introducing a new toolbar mode or new persisted line type.

**Tech Stack:** React 18, TypeScript, Vitest, React Testing Library, Vite, Tauri.

---

## File Structure

- Modify: `src/components/board/boardGeometry.ts`
  - Add `normalizeArrowSemantics(stageBlocks, notes, arrow)`.
  - Add helper functions for object-ref relation detection, free-drag side selection, note side selection from stage-bottom fallback, and semantic endpoint resolution.
  - Keep `withStageConnections()` as a compatibility wrapper that delegates to `normalizeArrowSemantics(stageBlocks, [], arrow)` until all call sites can pass notes.

- Modify: `src/components/board/boardGeometry.test.ts`
  - Add focused unit tests for semantic normalization.
  - Update the existing “stage horizontal only” expectations so stage bottom is allowed only for semantic annotation and downward free preview.

- Modify: `src/components/board/BoardWindow.tsx`
  - Replace preview/save/reconnect calls to `withStageConnections()` with `normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, arrow)`.
  - Track `activeArrowRelation` as `'free' | 'flow' | 'annotation'`.
  - Render draft arrows after semantic normalization so preview matches final save.
  - Use semantic endpoints for erasing and existing arrows.
  - Add semantic path control points for bottom anchors.

- Modify: `src/components/board/StageCardBlockView.tsx`
  - Add relation and anchor class props.
  - Render no explanatory text; only class-driven visual indicators.

- Modify: `src/components/board/FreeformNote.tsx`
  - Add relation and anchor class props.
  - Keep note body interactions unchanged.

- Modify: `src/styles/board.css`
  - Add `.is-arrow-target-flow`, `.is-arrow-target-annotation`, `.is-using-bottom-anchor`, `.is-using-left-anchor`, `.is-using-right-anchor`.
  - Use subtle outlines and small pseudo-element anchor dots.

- Modify: `src/components/board/BoardWindow.test.tsx`
  - Add interaction tests for stage-to-note preview/save, note-to-stage save, endpoint reconnect, and visual classes.

- Do not modify: `src/components/board/boardScene.ts`
  - Persisted schema already supports `SceneArrowEndpointRef.side = 'bottom'`; this implementation must not add a new persisted arrow type.

---

## Task 1: Geometry Semantics Unit Tests

**Files:**
- Modify: `src/components/board/boardGeometry.test.ts`
- Test: `src/components/board/boardGeometry.test.ts`

- [ ] **Step 1: Add imports and a note helper**

Change the import block at the top of `src/components/board/boardGeometry.test.ts` to include `normalizeArrowSemantics`:

```ts
import {
  findConnectableElementNearPoint,
  findStageBlockAtPoint,
  normalizeArrowSemantics,
  pointDistanceToSegment,
  resolveFloatingArrowEndpoints,
  withStageConnections
} from './boardGeometry';
```

Add this helper after the `stage()` helper:

```ts
const note = (id: string, x: number, y: number): SceneNote => ({
  id,
  text: id,
  x,
  y
});
```

- [ ] **Step 2: Add failing normalization tests**

Add these tests inside `describe('boardGeometry', () => { ... })`, near the existing `withStageConnections` test:

```ts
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
        targetRef: { kind: 'note', id: 'note_1', side: 'top' },
        sourceStageBlockId: undefined,
        targetStageBlockId: undefined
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
        sourceRef: { kind: 'note', id: 'note_1', side: 'top' },
        targetRef: { kind: 'stage', id: 'stage_1', side: 'bottom' },
        sourceStageBlockId: undefined,
        targetStageBlockId: undefined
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
```

- [ ] **Step 3: Add failing endpoint resolution tests**

Add these tests near the existing `resolveFloatingArrowEndpoints` tests:

```ts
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
      start: [265, 310],
      end: [305, 360]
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
      start: [305, 360],
      end: [265, 310]
    });
  });
```

- [ ] **Step 4: Run the focused geometry tests and verify failure**

Run:

```bash
npm test -- src/components/board/boardGeometry.test.ts
```

Expected: FAIL because `normalizeArrowSemantics` is not exported and current endpoint resolution forces stage sides through `normalizeStageSide()`.

- [ ] **Step 5: Commit only the failing tests if the workflow requires test commits**

Use this only if the team wants red-test commits:

```bash
git add src/components/board/boardGeometry.test.ts
git commit -m "test: cover semantic board arrow anchors"
```

If red-test commits are not wanted, leave the tests staged or unstaged and continue to Task 2.

---

## Task 2: Geometry Semantics Implementation

**Files:**
- Modify: `src/components/board/boardGeometry.ts`
- Test: `src/components/board/boardGeometry.test.ts`

- [ ] **Step 1: Add semantic helper types and functions**

In `src/components/board/boardGeometry.ts`, after `pointOnBoundsSide`, add:

```ts
type ArrowEndpointKey = 'sourceRef' | 'targetRef';

const oppositeEndpointKey = (key: ArrowEndpointKey): ArrowEndpointKey => (key === 'sourceRef' ? 'targetRef' : 'sourceRef');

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

const stageSideFromDrag = (stageBounds: ElementBounds, from: ScenePoint, to: ScenePoint): ConnectorSide => {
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
```

- [ ] **Step 2: Export `normalizeArrowSemantics`**

Add this exported function before `resolveFloatingArrowEndpoints`:

```ts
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
        side: closestNoteSideToPoint(targetBounds, stageBottom)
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
        side: closestNoteSideToPoint(sourceBounds, stageBottom)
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
            ? stageSideFromDrag(sourceBounds, endpointPoint(arrow, 'sourceRef'), oppositeEndpointPoint(arrow, 'sourceRef'))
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
            ? stageSideFromDrag(targetBounds, endpointPoint(arrow, 'targetRef'), oppositeEndpointPoint(arrow, 'targetRef'))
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
```

After adding this code, remove `oppositeEndpointKey` if TypeScript reports it is unused.

- [ ] **Step 3: Make endpoint resolution semantic-first**

Replace the first lines of `resolveFloatingArrowEndpoints` with semantic normalization:

```ts
export const resolveFloatingArrowEndpoints = (
  stageBlocks: StageCardBlock[],
  notes: SceneNote[],
  arrow: SceneArrow
): { start: ScenePoint; end: ScenePoint } | null => {
  const normalizedArrow = normalizeArrowSemantics(stageBlocks, notes, arrow);
  const sourceBounds = normalizedArrow.sourceRef ? getElementBounds(stageBlocks, notes, normalizedArrow.sourceRef) : null;
  const targetBounds = normalizedArrow.targetRef ? getElementBounds(stageBlocks, notes, normalizedArrow.targetRef) : null;
```

Then replace all later `arrow.` references inside this function with `normalizedArrow.`:

```ts
    if (sourceBounds.kind === 'stage' && targetBounds.kind === 'stage' && normalizedArrow.tracked) {
```

```ts
        normalizeConnectorSide(sourceBounds, normalizedArrow.sourceRef?.side, targetCenter)
```

```ts
      end: normalizedArrow.end
```

```ts
      start: normalizedArrow.start,
```

Keep the existing final `return null;`.

- [ ] **Step 4: Let stage bottom survive semantic refs**

Change `normalizeConnectorSide` so stage refs can use `bottom` when the semantic layer set it:

```ts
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
```

- [ ] **Step 5: Update `withStageConnections` as a compatibility wrapper**

Replace the body of `withStageConnections` with this exact implementation:

```ts
export const withStageConnections = (stageBlocks: StageCardBlock[], arrow: SceneArrow): SceneArrow => {
  const sourceStage = arrow.sourceRef ? undefined : findStageBlockAtPoint(stageBlocks, arrow.start);
  const targetStage = arrow.targetRef ? undefined : findStageBlockAtPoint(stageBlocks, arrow.end);
  return normalizeArrowSemantics(stageBlocks, [], {
    ...arrow,
    sourceRef: arrow.sourceRef ?? (sourceStage ? { kind: 'stage', id: sourceStage.id, side: 'right' } : undefined),
    targetRef: arrow.targetRef ?? (targetStage ? { kind: 'stage', id: targetStage.id, side: 'left' } : undefined)
  });
};
```

- [ ] **Step 6: Run geometry tests**

Run:

```bash
npm test -- src/components/board/boardGeometry.test.ts
```

Expected: PASS. If the old test named `uses only horizontal connector sides even when the pointer is above or below an element` fails, keep it only for `findConnectableElementNearPoint()` and do not make it assert that semantic annotation refs render horizontally.

- [ ] **Step 7: Commit geometry implementation**

Run:

```bash
git add src/components/board/boardGeometry.ts src/components/board/boardGeometry.test.ts
git commit -m "实现画板语义连线几何规则"
```

---

## Task 3: Board Preview, Save, and Reconnect Integration

**Files:**
- Modify: `src/components/board/BoardWindow.tsx`
- Modify: `src/components/board/BoardWindow.test.tsx`
- Test: `src/components/board/BoardWindow.test.tsx`

- [ ] **Step 1: Import the semantic normalizer**

In `src/components/board/BoardWindow.tsx`, update the geometry import:

```ts
import {
  getConnectableElementRefAtPoint,
  findConnectableElementNearPoint,
  normalizeArrowSemantics,
  pointDistanceToSegment,
  resolveFloatingArrowEndpoints,
  splitStrokeAtPoint,
  withStageConnections
} from './boardGeometry';
```

After all call sites are migrated, remove `withStageConnections` from this import.

- [ ] **Step 2: Add preview relation state**

Near `BoardElementSelection`, add:

```ts
type ArrowPreviewRelation = 'free' | 'flow' | 'annotation';
```

Near the current `activeArrowTarget` state, add:

```ts
const [activeArrowRelation, setActiveArrowRelation] = useState<ArrowPreviewRelation>('free');
```

Add this helper inside `BoardWindow`, before `beginArrow`:

```ts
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
```

- [ ] **Step 3: Normalize draft arrows during pointer move**

Replace the assignment in `moveArrow`:

```ts
    draftArrowRef.current = {
      ...draftArrowRef.current,
      end: point,
      targetRef: snapTarget?.ref
    };
```

with:

```ts
    const nextDraft = normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, {
      ...draftArrowRef.current,
      end: point,
      targetRef: snapTarget?.ref
    });
    setActiveArrowRelation(getArrowPreviewRelation(nextDraft));
    draftArrowRef.current = nextDraft;
```

Keep `setActiveArrowTarget(snapTarget?.ref ?? null);` before this block.

- [ ] **Step 4: Normalize new arrows before save**

Replace:

```ts
    const arrow = withStageConnections(renderedStageBlocks, draftArrow);
```

with:

```ts
    const arrow = normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, draftArrow);
```

Also reset the relation state in `finishArrow`:

```ts
    setActiveArrowRelation('free');
```

Place it next to `setActiveArrowTarget(null);`.

- [ ] **Step 5: Normalize endpoint dragging**

In `moveArrowEndpoint`, replace:

```ts
    const nextArrow: SceneArrow = withStageConnections(renderedStageBlocks, {
      ...currentArrow,
      [endpointDrag.endpoint]: point,
      ...(endpointDrag.endpoint === 'start' ? { sourceRef: snapTarget?.ref } : { targetRef: snapTarget?.ref })
    });
```

with:

```ts
    const nextArrow: SceneArrow = normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, {
      ...currentArrow,
      [endpointDrag.endpoint]: point,
      ...(endpointDrag.endpoint === 'start' ? { sourceRef: snapTarget?.ref } : { targetRef: snapTarget?.ref })
    });
```

After `const nextArrow` is created, add:

```ts
    setActiveArrowRelation(getArrowPreviewRelation(nextArrow));
```

In `finishArrowEndpointDrag`, reset relation:

```ts
    setActiveArrowRelation('free');
```

- [ ] **Step 6: Normalize arrows before rendering**

Replace `renderedArrows` calculation:

```ts
  const renderedArrows = (draftArrowRef.current ? [...renderedScene.arrows, draftArrowRef.current] : renderedScene.arrows).map(renderArrow);
```

with:

```ts
  const renderedArrows = (draftArrowRef.current ? [...renderedScene.arrows, draftArrowRef.current] : renderedScene.arrows)
    .map((arrow) => normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, arrow))
    .map(renderArrow);
```

This makes the last visible preview frame match the saved arrow.

- [ ] **Step 7: Add component tests for semantic save behavior**

In `src/components/board/BoardWindow.test.tsx`, add this test near the existing note-arrow test:

```ts
  test('stage-to-note arrows save as bottom-anchored annotation links without tracking', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getByLabelText('阶段标题'), { target: { value: '验证' } });
    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '补充说明' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCard = document.querySelector('.stage-card-block');
    if (!stageCard) throw new Error('stage card is missing');
    firePointer(stageCard, 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 260, 360);
    firePointer(surface, 'pointerup', 260, 360);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{
          tracked?: boolean;
          sourceRef?: { kind?: string; side?: string };
          targetRef?: { kind?: string; side?: string };
          sourceStageBlockId?: string;
          targetStageBlockId?: string;
        }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: false,
          sourceRef: expect.objectContaining({ kind: 'stage', side: 'bottom' }),
          targetRef: expect.objectContaining({ kind: 'note' })
        })
      );
      expect(sceneJson.arrows?.[0]?.sourceStageBlockId).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.targetStageBlockId).toBeUndefined();
      expect(arrowPath()).toHaveAttribute('d', expect.stringContaining('M 264 320'));
      expect(screen.queryByText(/追踪链路/)).not.toBeInTheDocument();
    });
  });
```

The path assertion uses the buffered point from stage bottom `[265, 310]` after a 10px connector gap toward the note. If the final curve starts at `M 265 320` or `M 271 318` because the note-side selection changes during implementation, update the assertion to check stored refs plus `arrowAnchors()[0]` `cy` greater than `300` instead of an exact path substring:

```ts
      expect(Number(arrowAnchors()[0]?.getAttribute('cy'))).toBeGreaterThan(300);
```

- [ ] **Step 8: Add endpoint reconnect tests**

Add this test near `a free arrow endpoint can be dragged later to connect a newly added stage card`:

```ts
  test('reconnecting a tracked stage arrow endpoint to a note clears tracking and moves the stage anchor to bottom', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '起点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '风险' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const anchors = arrowAnchors();
    expect(anchors).toHaveLength(2);
    firePointer(anchors[1], 'pointerdown', 420, 285);
    firePointer(surface, 'pointermove', 260, 360);
    firePointer(surface, 'pointerup', 260, 360);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{
          tracked?: boolean;
          sourceRef?: { kind?: string; side?: string };
          targetRef?: { kind?: string; side?: string };
          sourceStageBlockId?: string;
          targetStageBlockId?: string;
        }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: false,
          sourceRef: expect.objectContaining({ kind: 'stage', side: 'bottom' }),
          targetRef: expect.objectContaining({ kind: 'note' })
        })
      );
      expect(sceneJson.arrows?.[0]?.sourceStageBlockId).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.targetStageBlockId).toBeUndefined();
    });
  });
```

- [ ] **Step 9: Run component tests and fix coordinate drift in assertions**

Run:

```bash
npm test -- src/components/board/BoardWindow.test.tsx
```

Expected: PASS after implementation. If only exact SVG path substrings fail while stored arrow refs and anchor positions prove semantics, replace brittle path text checks with anchor coordinate checks.

- [ ] **Step 10: Commit integration**

Run:

```bash
git add src/components/board/BoardWindow.tsx src/components/board/BoardWindow.test.tsx
git commit -m "接入画板语义连线预览与重连"
```

---

## Task 4: Semantic Path Shape and Visual Feedback

**Files:**
- Modify: `src/components/board/BoardWindow.tsx`
- Modify: `src/components/board/StageCardBlockView.tsx`
- Modify: `src/components/board/FreeformNote.tsx`
- Modify: `src/styles/board.css`
- Modify: `src/components/board/BoardWindow.test.tsx`

- [ ] **Step 1: Add anchor-side helpers in `BoardWindow.tsx`**

Near `getHorizontalBezierControlPoints`, add:

```ts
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
```

Change `getAutomaticArrowPath` to accept the arrow:

```ts
const getAutomaticArrowPath = (arrow: SceneArrow, start: ScenePoint, end: ScenePoint) => {
  const controlPoints =
    arrow.sourceRef?.side === 'bottom' || arrow.targetRef?.side === 'bottom' || arrow.sourceRef?.side === 'top' || arrow.targetRef?.side === 'top'
      ? getSemanticBezierControlPoints(arrow, start, end)
      : getHorizontalBezierControlPoints(start, end);
  return `${pointPathCommand('M', start)} C ${Math.round(controlPoints.first[0])} ${Math.round(controlPoints.first[1])} ${Math.round(controlPoints.second[0])} ${Math.round(controlPoints.second[1])} ${Math.round(end[0])} ${Math.round(end[1])}`;
};
```

Change `getArrowPath`:

```ts
  const getArrowPath = (arrow: SceneArrow) => {
    const endpoints = getArrowConnectorEndpoints(arrow);
    return getAutomaticArrowPath(arrow, endpoints.start, endpoints.end);
  };
```

Change `getAutomaticArrowPathPoints` to accept `arrow` and use the same control-point function. Then update eraser code to call:

```ts
      const arrowPoints = getAutomaticArrowPathPoints(arrow, connectorEndpoints.start, connectorEndpoints.end);
```

- [ ] **Step 2: Extend stage component props**

In `src/components/board/StageCardBlockView.tsx`, add these props:

```ts
  arrowRelation: 'free' | 'flow' | 'annotation';
  activeAnchorSide: 'left' | 'right' | 'top' | 'bottom' | null;
```

Add them to the function destructuring.

Replace the `className` expression with:

```ts
    className={`stage-card-block status-border-${stageBlock.colorStatus} ${isCurrent ? 'is-current' : ''} ${isLinked ? 'is-linked' : ''} ${isSelected ? 'is-selected' : ''} ${isArrowTarget ? 'is-arrow-target' : ''} ${isArrowTarget && arrowRelation === 'flow' ? 'is-arrow-target-flow' : ''} ${isArrowTarget && arrowRelation === 'annotation' ? 'is-arrow-target-annotation' : ''} ${activeAnchorSide ? `is-using-${activeAnchorSide}-anchor` : ''}`}
```

- [ ] **Step 3: Extend note component props**

In `src/components/board/FreeformNote.tsx`, add the same props:

```ts
  arrowRelation: 'free' | 'flow' | 'annotation';
  activeAnchorSide: 'left' | 'right' | 'top' | 'bottom' | null;
```

Replace the `className` expression with:

```ts
    className={`freeform-note ${isSelected ? 'is-selected' : ''} ${isArrowTarget ? 'is-arrow-target' : ''} ${isArrowTarget && arrowRelation === 'flow' ? 'is-arrow-target-flow' : ''} ${isArrowTarget && arrowRelation === 'annotation' ? 'is-arrow-target-annotation' : ''} ${activeAnchorSide ? `is-using-${activeAnchorSide}-anchor` : ''}`}
```

- [ ] **Step 4: Pass visual state from `BoardWindow`**

Before rendering notes/stages, add:

```ts
  const activeArrowAnchorSideFor = (kind: 'stage' | 'note', id: string): SceneArrowEndpointRef['side'] | null => {
    const activeArrow = arrowEndpointDragPreview ?? draftArrowRef.current;
    if (!activeArrow) return null;
    const normalizedArrow = normalizeArrowSemantics(renderedStageBlocks, renderedScene.notes, activeArrow);
    if (normalizedArrow.sourceRef?.kind === kind && normalizedArrow.sourceRef.id === id) return normalizedArrow.sourceRef.side;
    if (normalizedArrow.targetRef?.kind === kind && normalizedArrow.targetRef.id === id) return normalizedArrow.targetRef.side;
    return null;
  };
```

Pass these props to `FreeformNote`:

```tsx
                arrowRelation={activeArrowRelation}
                activeAnchorSide={activeArrowAnchorSideFor('note', note.id)}
```

Pass these props to `StageCardBlockView`:

```tsx
                arrowRelation={activeArrowRelation}
                activeAnchorSide={activeArrowAnchorSideFor('stage', stageBlock.id)}
```

- [ ] **Step 5: Add subtle CSS feedback**

In `src/styles/board.css`, replace the existing shared arrow target block:

```css
.freeform-note.is-arrow-target,
.stage-card-block.is-arrow-target {
  outline: 3px solid rgba(245, 158, 11, 0.55);
  outline-offset: 5px;
}
```

with:

```css
.freeform-note.is-arrow-target,
.stage-card-block.is-arrow-target {
  outline: 2px solid rgba(13, 148, 136, 0.26);
  outline-offset: 5px;
}

.freeform-note.is-arrow-target-flow,
.stage-card-block.is-arrow-target-flow {
  outline-color: rgba(37, 99, 235, 0.34);
}

.freeform-note.is-arrow-target-annotation,
.stage-card-block.is-arrow-target-annotation {
  outline-color: rgba(13, 148, 136, 0.38);
  background-image: linear-gradient(180deg, rgba(240, 253, 250, 0.82), rgba(255, 255, 255, 0));
}

.stage-card-block::after,
.freeform-note::after {
  position: absolute;
  width: 9px;
  height: 9px;
  content: '';
  pointer-events: none;
  background: #f8fafc;
  border: 2px solid rgba(13, 148, 136, 0.66);
  border-radius: 999px;
  opacity: 0;
  box-shadow: 0 2px 5px rgba(15, 23, 42, 0.14);
}

.stage-card-block.is-using-bottom-anchor::after,
.freeform-note.is-using-bottom-anchor::after {
  bottom: -7px;
  left: 50%;
  transform: translateX(-50%);
  opacity: 1;
}

.stage-card-block.is-using-left-anchor::after,
.freeform-note.is-using-left-anchor::after {
  top: 50%;
  left: -7px;
  transform: translateY(-50%);
  opacity: 1;
}

.stage-card-block.is-using-right-anchor::after,
.freeform-note.is-using-right-anchor::after {
  top: 50%;
  right: -7px;
  transform: translateY(-50%);
  opacity: 1;
}

.stage-card-block.is-using-top-anchor::after,
.freeform-note.is-using-top-anchor::after {
  top: -7px;
  left: 50%;
  transform: translateX(-50%);
  opacity: 1;
}
```

- [ ] **Step 6: Add visual class test**

Add this test in `BoardWindow.test.tsx`:

```ts
  test('dragging from a stage to a note previews annotation target and bottom anchor classes', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCard = document.querySelector('.stage-card-block');
    const noteCard = document.querySelector('.freeform-note');
    if (!stageCard || !noteCard) throw new Error('board elements are missing');

    firePointer(stageCard, 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 260, 360);

    expect(stageCard).toHaveClass('is-using-bottom-anchor');
    expect(noteCard).toHaveClass('is-arrow-target-annotation');
  });
```

- [ ] **Step 7: Run focused component tests**

Run:

```bash
npm test -- src/components/board/BoardWindow.test.tsx
```

Expected: PASS.

- [ ] **Step 8: Commit visual feedback**

Run:

```bash
git add src/components/board/BoardWindow.tsx src/components/board/StageCardBlockView.tsx src/components/board/FreeformNote.tsx src/styles/board.css src/components/board/BoardWindow.test.tsx
git commit -m "优化画板语义连线视觉反馈"
```

---

## Task 5: Full Verification and Browser Runtime Check

**Files:**
- Modify only if verification exposes a defect in files already touched by Tasks 1-4.

- [ ] **Step 1: Run all frontend tests**

Run:

```bash
npm test
```

Expected: PASS.

- [ ] **Step 2: Run production build**

Run:

```bash
npm run build
```

Expected: PASS with Vite build output and no TypeScript errors.

- [ ] **Step 3: Run Rust check if Tauri source was touched by concurrent work**

Run this because the worktree already contains Tauri file modifications:

```bash
cargo check
```

Expected: PASS. If this command must be run from `src-tauri`, use:

```bash
cargo check --manifest-path src-tauri/Cargo.toml
```

- [ ] **Step 4: Start browser dev server**

Run:

```bash
npm run dev
```

Expected: Vite serves the app at `http://127.0.0.1:1420/`.

- [ ] **Step 5: Browser-check the interaction**

In the browser at `http://127.0.0.1:1420/`, verify:

- Create two stage cards and one note.
- Select the arrow tool.
- Drag from stage card 1 to stage card 2.
- Confirm preview and saved line are a workflow relation from right side to left side.
- Drag from stage card 1 to the note.
- Confirm the stage endpoint switches to the bottom during preview before mouse release.
- Release and confirm the saved line still starts from the stage bottom.
- Select the arrow and drag the note endpoint onto a stage.
- Confirm it becomes a tracked stage-to-stage workflow relation with no stale annotation behavior.
- Drag a workflow endpoint back to the note.
- Confirm tracking clears and the stage endpoint moves to the bottom.

- [ ] **Step 6: Inspect final worktree**

Run:

```bash
git status --short
```

Expected: only the intended files from this plan are modified. Existing unrelated modifications may still appear; do not revert them.

- [ ] **Step 7: Commit final verification fixes if any were required**

If Task 5 required code fixes, run:

```bash
git add src/components/board src/styles/board.css
git commit -m "修正画板语义连线验证问题"
```

If Task 5 required no code fixes, do not create an empty commit.

---

## Self-Review

- Spec coverage:
  - Stage-to-stage workflow relation: Task 1 and Task 2 normalize `stage -> stage` to `right -> left`, `tracked=true`, and stage ids.
  - Stage-to-note and note-to-stage annotation relation: Task 1 and Task 2 normalize stage endpoints to `bottom`, select note side from stage-bottom fallback, and clear tracking fields.
  - Start-from-stage ambiguity: Task 2 uses `stageSideFromDrag()` for un-snapped free preview and Task 3 applies normalization during every preview move.
  - Preview/save consistency: Task 3 normalizes draft, rendered, and saved arrows with the same function.
  - Reconnect behavior: Task 3 changes endpoint dragging to semantic normalization and adds a reconnect test.
  - Visual feedback: Task 4 adds relation classes and anchor-side classes without explanatory UI text.
  - Path shape: Task 4 routes bottom/top anchors with side-aware cubic control points.
  - Browser verification: Task 5 requires runtime interaction checks.

- Placeholder scan:
  - This plan contains no incomplete placeholders, no unspecified test commands, and no unnamed files.

- Type consistency:
  - `ArrowPreviewRelation` is defined in `BoardWindow.tsx` and matching literal unions are added to component props.
  - `SceneArrowEndpointRef['side']` is reused for anchor-side props.
  - `normalizeArrowSemantics(stageBlocks, notes, arrow): SceneArrow` is used consistently in geometry, preview, save, reconnect, and rendering.
