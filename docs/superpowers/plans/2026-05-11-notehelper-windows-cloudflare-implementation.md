# NoteHelper Implementation Plan

> **For agentic workers:** Implement task-by-task and keep checkboxes updated. The spec is the source of truth for product scope and UI behavior.

**Goal:** Build a Windows desktop app for goal-anchor tracking, floating reminder cards, event-flow boards, local SQLite persistence, AI flow summary, and Cloudflare-ready sync boundaries.

**Architecture:** Tauri owns Windows integration and commands. React owns the three window surfaces. TypeScript domain functions own state transitions and selectors. SQLite persists local state first; sync service boundaries prepare for Cloudflare Workers + D1.

**Tech Stack:** Tauri 2, React, TypeScript, Vite, SQLite, `@tauri-apps/plugin-sql`, `React Flow / XYFlow`, Vitest, React Testing Library, Cloudflare Workers + D1 contracts.

---

## 1. Source Documents

- Product/design source: `docs/superpowers/specs/2026-05-11-notehelper-windows-cloudflare-design.md`
- UI references: `示例图/控制台示例图.png`, `示例图/卡片示例图.png`, `示例图/画板示例图.png`
- Cloudflare API contract: `docs/cloudflare/sync-api.md`
- D1 schema: `docs/cloudflare/d1-schema.sql`

This plan intentionally does not repeat full code templates or the full data model. Read the spec first, then execute the tasks below.

## 2. File Map

Frontend shell:

- `package.json`
- `index.html`
- `vite.config.ts`
- `tsconfig.json`
- `src/main.tsx`
- `src/app/App.tsx`
- `src/app/routeWindow.ts`
- `src/app/windowBridge.ts`
- `src/app/NoteHelperStore.tsx`

Domain:

- `src/domain/types.ts`
- `src/domain/defaults.ts`
- `src/domain/ids.ts`
- `src/domain/selectors.ts`
- `src/domain/mutations.ts`
- `src/domain/validation.ts`
- `src/domain/repository.ts`
- `src/domain/syncTypes.ts`
- `src/domain/syncService.ts`
- `src/domain/cloudflareSyncClient.ts`
- `src/domain/localSqliteRepository.ts`
- `src/domain/flowSummary.ts`

UI:

- `src/components/console/*`
- `src/components/floating-card/*`
- `src/components/board/*`
- `src/components/shared/*`
- `src/styles/tokens.css`
- `src/styles/base.css`
- `src/styles/console.css`
- `src/styles/floating-card.css`
- `src/styles/board.css`

Testing:

- `src/test/setup.ts`
- `src/test/fixtures.ts`
- Component and domain tests beside the files they validate, or under `src/test/` if the project standardizes there.

Tauri:

- `src-tauri/Cargo.toml`
- `src-tauri/tauri.conf.json`
- `src-tauri/build.rs`
- `src-tauri/src/main.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/windows.rs`
- `src-tauri/src/tray.rs`

Docs:

- `docs/cloudflare/sync-api.md`
- `docs/cloudflare/d1-schema.sql`
- `README.md`

## 3. Implementation Tasks

### Task 1: Scaffold App

Create the Tauri + React + TypeScript + Vite project skeleton.

Acceptance:

- `npm run build` type-checks and builds the React app.
- Tauri compile reaches the app builder stage.
- The initial window renders a minimal route-aware React shell.

Notes:

- Use current stable versions unless the repo already pins versions.
- Keep scripts conventional: `dev`, `build`, `test`, and `tauri`.
- Configure Vitest with jsdom and React Testing Library setup.

### Task 2: Domain Model and Pure Logic

Implement domain types from the spec, default values, ID helpers, selectors, validation, and pure mutations.

Acceptance:

- Cards can be created, updated, searched, moved to trash, restored, and permanently deleted.
- Nodes can be created, edited, moved, deleted, and marked as current.
- Edges can be created, edited, deleted, and assigned labels/status colors.
- Deleting or trashing a card handles related nodes/edges consistently.
- Tests cover selectors and mutations without React or Tauri.

### Task 3: AI Flow Summary Boundary

Implement a small `flowSummary` domain module for the board summary panel.

Acceptance:

- Given card, nodes, edges, and current node, it returns a concise local-rule summary.
- It handles empty boards, missing current node, blocked nodes, completed paths, and paused cards.
- The implementation is isolated behind a function/interface so a real AI provider can replace it later.

### Task 4: SQLite Repository and Sync Metadata

Implement repository interfaces, local SQLite persistence, sync metadata helpers, outbox, sync cursor, and sync error log.

Acceptance:

- Local writes are transactional where multiple tables change together.
- Business data persists across app restarts.
- `WindowState` remains local-only.
- Outbox records create/update/trash/restore/permanent-delete operations.
- Tests cover repository mapping and sync metadata behavior where practical.

### Task 5: Sync Service Boundary

Implement `syncService` and `cloudflareSyncClient` against the docs in `docs/cloudflare/`.

Acceptance:

- Push sends outbox items using the documented `/sync/push` shape.
- Pull reads the documented `/sync/pull` shape and merges by first-version last-write-wins rules.
- Device bind uses the documented `/devices/bind` shape.
- Failures are captured without blocking local editing.

### Task 6: Window Routing and Tauri Commands

Implement route parsing, frontend window bridge, Rust window helpers, and command registration.

Acceptance:

- App can render console, floating-card, or board routes based on window/query parameters.
- Opening the same card/window type focuses the existing window instead of creating duplicates.
- Floating cards support always-on-top pinning.
- Closing floating card or board windows does not delete data.

### Task 7: Store Provider and Shared Controls

Implement the React store provider and reusable controls.

Acceptance:

- UI actions call domain mutations and repository methods through one store boundary.
- Shared controls cover icon buttons, status dots, segmented/status controls, text inputs, dialogs, and toolbars.
- Loading and error states are represented without blocking the whole app unnecessarily.

### Task 8: Console Window

Build the console UI to match `示例图/控制台示例图.png`.

Acceptance:

- Centered title bar with three window dots.
- Search field filters cards.
- Card list shows status dot, title, and target.
- Selected/hovered card shows quick actions for floating card and board.
- Bottom dashed “新建卡片” entry opens creation flow.
- Trash/restore/permanent-delete path is reachable.
- Component tests cover search, create, edit, delete/restore, and open actions.

### Task 9: Floating Card Window

Build the floating card UI to match `示例图/卡片示例图.png`.

Acceptance:

- Shows title, goal, current node, status, and progress.
- Provides pin/unpin, open-board, and retract/close actions.
- Reflects current-node changes made in the board.
- Component tests cover rendering and primary actions.

### Task 10: Board Window

Build the React Flow board UI to match `示例图/画板示例图.png`.

Acceptance:

- Top bar and toolbar match the reference structure.
- Nodes render with status color and current-node badge.
- Edges render with editable labels.
- User can add, edit, drag, delete nodes.
- User can connect nodes and delete/edit edges.
- User can set current node.
- Zoom controls work.
- Right-bottom AI flow summary panel renders and updates from board state.
- Component tests cover core board interactions where practical.

### Task 11: Visual Polish and Accessibility

Apply the shared visual system from the spec and screenshots.

Acceptance:

- Colors, glass panels, typography, spacing, rounded corners, and status indicators are consistent across all windows.
- Icon buttons use accessible labels/tooltips.
- Keyboard focus is visible.
- Text does not overflow buttons, cards, dialogs, or toolbar controls.
- UI remains coherent at the default window sizes in the spec.

### Task 12: Documentation and Verification

Write README usage notes and run final checks.

Acceptance:

- `README.md` explains setup, dev, build, test, and sync-contract status.
- Cloudflare contract docs remain consistent with sync client behavior.
- Automated checks pass:
  - `npm run build`
  - `npm run test`
  - Tauri compile/build command appropriate for the local environment
- Manual Windows checks pass:
  - Open console.
  - Create, search, edit, delete, restore card.
  - Open floating card.
  - Pin and unpin floating card.
  - Open board.
  - Create, edit, drag, and delete node.
  - Connect nodes and edit edge label.
  - Set status colors.
  - Set current node.
  - Verify floating card displays current node.
  - Verify AI summary updates.
  - Zoom in, zoom out, reset.
  - Close and reopen app; verify data remains.

## 4. Implementation Order

1. Scaffold app.
2. Build domain tests and pure mutations.
3. Add AI flow summary boundary.
4. Add SQLite repository and sync metadata.
5. Add sync service/client boundary.
6. Add routing and Tauri window commands.
7. Build store and shared controls.
8. Build console.
9. Build floating card.
10. Build board.
11. Polish UI and accessibility.
12. Run full verification.

## 5. Review Notes

- The spec owns product scope, UI intent, architecture, data model, and acceptance criteria.
- This plan owns execution order and implementation checkpoints.
- Cloudflare payload and schema details live only in `docs/cloudflare/`.
- AI summary is in scope, but first implementation can be local-rule based behind a replaceable boundary.
