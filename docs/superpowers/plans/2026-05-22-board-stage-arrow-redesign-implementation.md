# Board Stage Arrow Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace fragile freehand arrow completion with connector-based stage and note arrows.

**Architecture:** Store arrow endpoint ownership on `SceneArrow`, then render attached endpoints from live stage/note positions. Stage-to-stage endpoints set tracked stage ids; note-involved endpoints stay visual only.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library, CSS.

---

### Task 1: Scene And Geometry Types

**Files:**
- Modify: `src/components/board/boardScene.ts`
- Modify: `src/components/board/boardGeometry.ts`
- Test: `src/components/board/boardGeometry.test.ts`

- [ ] Add `SceneArrowEndpointRef` with `kind`, `id`, and `side`.
- [ ] Extend `SceneArrow` with optional `sourceRef` and `targetRef`.
- [ ] Add geometry helpers to resolve stage and note connector points.
- [ ] Keep `withStageConnections` compatible with coordinate-created arrows.
- [ ] Verify geometry tests fail first, then pass.

### Task 2: Connector Interaction

**Files:**
- Modify: `src/components/board/BoardWindow.tsx`
- Modify: `src/components/board/StageCardBlockView.tsx`
- Modify: `src/components/board/FreeformNote.tsx`
- Test: `src/components/board/BoardWindow.test.tsx`

- [ ] Add failing tests for stage connector release, branch arrows, and note arrows.
- [ ] Start arrows only from object connectors in arrow mode.
- [ ] Finish arrows by target connector ref, avoiding pointer-capture target loss.
- [ ] Render attached arrows from refs so card/note movement updates line endpoints.
- [ ] Keep canvas arrows possible only if needed for existing tests, but object arrows are the main path.

### Task 3: Remove Text Box Tool

**Files:**
- Modify: `src/components/board/BoardToolbar.tsx`
- Modify: `src/components/board/BoardWindow.tsx`
- Modify: `src/components/board/boardScene.ts`
- Test: `src/components/board/BoardWindow.test.tsx`

- [ ] Add failing test that `新增文本` is absent.
- [ ] Remove toolbar prop and button for text creation.
- [ ] Stop rendering `FreeformTextItem`.
- [ ] Keep scene reader tolerant of existing `texts`.

### Task 4: Note Visual Style

**Files:**
- Modify: `src/styles/board.css`
- Test: `src/components/board/BoardWindow.test.tsx`

- [ ] Add a test-visible class expectation for note connector behavior.
- [ ] Change note CSS to brown-yellow paper styling.
- [ ] Verify note text editing and deletion still work.

### Task 5: Verification

**Commands:**
- `cmd /c npm test -- src/components/board/BoardWindow.test.tsx src/components/board/boardScene.test.ts src/components/board/boardGeometry.test.ts src/domain/flowSummary.test.ts`
- `cmd /c npm run build`
- `cmd /c npm test`

**Expected:** Board tests and build pass. Full suite may still show the existing unrelated `roundedWindowSurface.test.ts` string assertion failure.
