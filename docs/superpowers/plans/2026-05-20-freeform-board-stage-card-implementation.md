# Freeform Board Stage Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the React Flow-style board with a freeform Excalidraw-inspired board where typed stage card blocks are the only source of current progress synchronization.

**Architecture:** Extend the existing JSON-backed `NoteHelperState` with board scenes and stage card blocks. Keep hand-drawn/freeform board content in `BoardScene`, keep stage progress in first-class `StageCardBlock` records, and update console/detached card selectors to read `Card.currentStageBlockId`.

**Tech Stack:** React 18, TypeScript, Vite, Vitest, existing Tauri/local JSON repository, lightweight DOM/SVG freeform board controls for first implementation.

---

## File Structure

- Modify `src/domain/types.ts`: add `BoardScene`, `StageCardBlock`, and `Card.currentStageBlockId`.
- Modify `src/domain/defaults.ts`: initialize `boardScenes` and `stageBlocks`.
- Modify `src/domain/mutations.ts`: add board scene and stage block mutations; update card deletion cleanup.
- Modify `src/domain/selectors.ts`: add stage selectors and update current stage text fallback.
- Modify `src/app/NoteHelperStore.tsx`: expose scene/stage actions to UI.
- Replace `src/components/board/BoardWindow.tsx`: implement freeform board surface, hand drawing, text/notes, stage cards, current-stage marking.
- Modify `src/styles/board.css`: restyle board as freeform whiteboard.
- Modify tests: `src/domain/mutations.test.ts`, `src/domain/flowSummary.test.ts` if needed, and `src/components/board/BoardWindow.test.tsx`.

## Task 1: Domain Model And Mutations

**Files:**
- Modify: `src/domain/types.ts`
- Modify: `src/domain/defaults.ts`
- Modify: `src/domain/selectors.ts`
- Modify: `src/domain/mutations.ts`
- Test: `src/domain/mutations.test.ts`

- [ ] **Step 1: Write failing tests**

Add tests proving:

```ts
test('creates stage card blocks and marks one as current stage', () => {
  const state = createCard(createInitialState(), {
    id: 'card_1',
    title: '目标',
    goal: '目标',
    now: '2026-05-20T00:00:00.000Z'
  });
  const withStage = createStageCardBlock(state, {
    id: 'stage_1',
    cardId: 'card_1',
    sceneElementId: 'element_1',
    title: '整理需求',
    x: 120,
    y: 160,
    now: '2026-05-20T00:01:00.000Z'
  });
  const current = markCurrentStageBlock(withStage, 'card_1', 'stage_1', '2026-05-20T00:02:00.000Z');

  expect(current.stageBlocks[0]?.title).toBe('整理需求');
  expect(current.cards[0]?.currentStageBlockId).toBe('stage_1');
  expect(getCurrentStageText(current, 'card_1')).toBe('整理需求');
});
```

Also add tests for deleting current stage clearing `currentStageBlockId`, saving a board scene, and trash/permanent delete cleaning scenes/stages.

- [ ] **Step 2: Run red tests**

Run: `npm test -- src/domain/mutations.test.ts`

Expected: FAIL because `createStageCardBlock`, `markCurrentStageBlock`, and state fields do not exist.

- [ ] **Step 3: Implement domain model**

Add:

```ts
export type BoardScene = {
  cardId: string;
  sceneJson: unknown;
  updatedAt: string;
  sync: SyncMeta;
};

export type StageCardBlock = {
  id: string;
  cardId: string;
  sceneElementId: string;
  title: string;
  note: string;
  x: number;
  y: number;
  colorStatus: ColorStatus;
  createdAt: string;
  updatedAt: string;
  sync: SyncMeta;
};
```

Extend `NoteHelperState` with `boardScenes: BoardScene[]` and `stageBlocks: StageCardBlock[]`. Extend `Card` with optional `currentStageBlockId?: string | null` for compatibility with older saved states.

- [ ] **Step 4: Implement mutations/selectors**

Implement pure functions:

```ts
createStageCardBlock(state, input)
updateStageCardBlock(state, stageBlockId, input)
deleteStageCardBlock(state, stageBlockId, now)
markCurrentStageBlock(state, cardId, stageBlockId, now)
saveBoardScene(state, cardId, sceneJson, now)
```

Update `getCurrentStageText` to prefer `currentStageBlockId`, then legacy `currentNodeId`, then first stage block, then first node, then `未设置当前阶段`.

- [ ] **Step 5: Run green tests**

Run: `npm test -- src/domain/mutations.test.ts`

Expected: PASS.

## Task 2: Store Actions

**Files:**
- Modify: `src/app/NoteHelperStore.tsx`
- Test: existing component/domain tests compile through `tsc`

- [ ] **Step 1: Write failing compile expectation**

Run: `npm run build`

Expected: FAIL after Task 1 until store imports and context type expose the new mutation functions.

- [ ] **Step 2: Implement store actions**

Expose:

```ts
createStageCardBlockAction(cardId, title, x, y): string
updateStageCardBlockAction(stageBlockId, input): void
deleteStageCardBlockAction(stageBlockId): void
markCurrentStageBlockAction(cardId, stageBlockId): void
saveBoardSceneAction(cardId, sceneJson): void
```

- [ ] **Step 3: Run compile check**

Run: `npm run build`

Expected: PASS or fail only on board UI tests that Task 3 will update.

## Task 3: Freeform Board UI

**Files:**
- Replace: `src/components/board/BoardWindow.tsx`
- Modify: `src/styles/board.css`
- Test: `src/components/board/BoardWindow.test.tsx`

- [ ] **Step 1: Write failing component tests**

Add tests proving:

```ts
test('creates a typed stage block and marks it current', async () => {
  renderBoardForCard('card_1');
  await user.click(screen.getByRole('button', { name: '新增阶段' }));
  await user.type(screen.getByLabelText('阶段标题'), '整理需求');
  await user.click(screen.getByRole('button', { name: '设为当前阶段' }));
  expect(screen.getByText('当前阶段：整理需求')).toBeInTheDocument();
});

test('freeform notes do not change current stage', async () => {
  renderBoardForCard('card_1');
  await user.click(screen.getByRole('button', { name: '新增便签' }));
  await user.type(screen.getByLabelText('便签内容'), '一个想法');
  expect(screen.getByText('当前阶段：未设置当前阶段')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run red component tests**

Run: `npm test -- src/components/board/BoardWindow.test.tsx`

Expected: FAIL because the current UI is React Flow and has no freeform stage controls.

- [ ] **Step 3: Implement UI**

Implement a first freeform board with:

- Toolbar: select, draw, text, note, stage, zoom in/out, fit.
- Freeform stage card blocks from `state.stageBlocks`.
- Text/note/drawing elements saved into `BoardScene.sceneJson`.
- Current stage badge and `设为当前阶段` action.
- Card anchor showing goal and current stage.

- [ ] **Step 4: Run green component tests**

Run: `npm test -- src/components/board/BoardWindow.test.tsx`

Expected: PASS.

## Task 4: Migration And Compatibility

**Files:**
- Modify: `src/app/NoteHelperStore.tsx`
- Modify: `src/domain/mutations.ts`
- Test: `src/domain/mutations.test.ts`

- [ ] **Step 1: Write failing migration tests**

Add tests proving older loaded states without `boardScenes`, `stageBlocks`, or `currentStageBlockId` normalize safely and legacy `currentNodeId` still displays as current stage text.

- [ ] **Step 2: Run red tests**

Run: `npm test -- src/domain/mutations.test.ts`

Expected: FAIL until normalization is implemented.

- [ ] **Step 3: Implement normalization**

Add a small state normalization function that ensures arrays exist and every card has `currentStageBlockId: card.currentStageBlockId ?? null`.

- [ ] **Step 4: Run green tests**

Run: `npm test -- src/domain/mutations.test.ts`

Expected: PASS.

## Task 5: Full Verification

**Files:**
- All modified files

- [ ] **Step 1: Run focused tests**

Run:

```powershell
npm test -- src/domain/mutations.test.ts src/components/board/BoardWindow.test.tsx
```

Expected: PASS.

- [ ] **Step 2: Run full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 3: Run production build**

Run: `npm run build`

Expected: PASS.

- [ ] **Step 4: Review git diff**

Run: `git diff --stat` and `git diff --check`

Expected: only planned files changed, no whitespace errors.

## Self-Review

Spec coverage:

- Freeform drawing/text/notes/stage cards covered by Task 3.
- Stage card as only sync source covered by Tasks 1 and 3.
- Card/floating-card current stage selectors covered by Task 1.
- Legacy compatibility covered by Task 4.
- Verification covered by Task 5.

No placeholders remain. Type names are consistent: `BoardScene`, `StageCardBlock`, and `Card.currentStageBlockId`.
