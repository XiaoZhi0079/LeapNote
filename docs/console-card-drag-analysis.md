# Console Card Drag Issue Analysis

Date: 2026-05-31

Status: reviewed by four parallel sub-agents covering frontend drag, native window behavior, state persistence, and test coverage. The review corrected several details from the first draft and identified one higher-priority persistence race.

## Scope

This document analyzes the current problems around operating cards from the console window:

- Dragging a console card out to the desktop.
- Dragging a detached card back into the console.
- Card stutter, temporary disappearance, and incorrect window z-order while dragging.

The analysis is based on static code inspection. No runtime reproduction or instrumentation has been performed yet.

## Relevant Code Paths

Frontend:

- `src/components/console/ConsoleWindow.tsx`
- `src/components/detached-card/DetachedCardWindow.tsx`
- `src/app/windowBridge.ts`
- `src/app/NoteHelperStore.tsx`
- `src/domain/mutations.ts`
- `src/domain/selectors.ts`
- `src/styles/console.css`
- `src/styles/detached-card.css`

Tauri/Rust:

- `src-tauri/src/windows.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/tauri.conf.json`

Tests already touching this behavior:

- `src/components/console/ConsoleWindow.test.tsx`
- `src/components/detached-card/DetachedCardWindow.test.tsx`
- `src/app/windowBridge.test.ts`

## Current Architecture

### Console Card Drag Out

In `ConsoleWindow.tsx`, a slot card starts as an in-DOM console card. On pointer movement:

1. `startCardDrag` stores card metadata, pointer offset, card size, and start position.
2. `moveCardDrag` updates React drag state on every pointer move.
3. After movement exceeds `CARD_DRAG_THRESHOLD`, if the pointer is outside the card list, the original card gets `is-dragging-origin` and becomes transparent.
4. A fixed-position `.drag-card-ghost` is rendered inside the console window as the visible drag proxy.
5. On pointer up outside the card list, `finishCardDrag`:
   - sets drag phase to `opening`,
   - computes a screen position,
   - opens or focuses a detached card window with `openDetachedCardAt`,
   - then calls `detachCardAction` to mark the card as `placement: 'detached'`.

### Detached Card Drag Back

In `DetachedCardWindow.tsx`, a detached card is its own Tauri webview window. On pointer movement:

1. `startDrag` gets the global cursor position and current native window outer position.
2. It stores `offsetX`/`offsetY` between cursor and window top-left.
3. `moveDrag` starts `runPendingMoveLoop`.
4. The move loop repeatedly:
   - reads global cursor position,
   - moves the current native window with `moveCurrentWindowTo`,
   - emits `notehelper:detached-card-drag-move` to the main window.
5. The console receives drag move events, refreshes its native outer position, hit-tests the card list in screen coordinates, and renders a dock placeholder.
6. On pointer up in the detached card window:
   - it updates detached card position in local store,
   - emits `notehelper:detached-card-drop`.
7. The console receives the drop event:
   - hit-tests the card/list overlap,
   - calls `dockCardAtAction`,
   - emits dock confirmation back to the detached card window.
8. The detached card window receives dock confirmation, flushes state, and closes itself.

### State Visibility Rule

`selectors.ts` only returns active, non-deleted, slot cards for the console list:

```ts
(card.placement ?? 'slot') === 'slot'
```

Detached cards are therefore intentionally absent from the console list. Once a card is marked detached, the detached card window is the only visible representation.

## Findings After Review

### Finding 1: Detached card dragging is native-call heavy

The detached-card move loop coalesces rapid pointer moves, so it is not literally doing full work for every raw pointer event. However, each processed move still crosses several async boundaries:

- `getCursorScreenPosition`
- `moveCurrentWindowTo`
- `emitDetachedCardDragMove`
- main-window event listener
- `getCurrentWindowOuterPosition` in the console before hit testing
- React state update for dock placeholder

This makes dragging sensitive to event frequency, native window API latency, and main-window rendering pressure.

Evidence:

- `DetachedCardWindow.tsx` runs the move loop in `runPendingMoveLoop`.
- `ConsoleWindow.tsx` calls `refreshWindowPhysicalOrigin` inside both detached drag move and drop handlers.
- The code coalesces pending moves, which suggests prior awareness that the move path can be overloaded. Coalescing helps but does not remove the cost of the cross-window/native calls.

Likely user-visible result:

- Drag stutter.
- Delayed placeholder updates.
- The card visually lagging behind the cursor.

Confidence: high for performance risk, medium until runtime timing is measured.

### Finding 2: Drag-out/open-detach sequencing can create temporary visibility gaps, but not because `slot` placement prevents detached rendering

When dragging a console card out, `finishCardDrag` opens/focuses the detached window before calling `detachCardAction`.

This avoids removing the original card before the native window exists. A first-draft concern was that the detached window may load a state where the card is still a slot card. Review found that this is not itself a missing-card cause: `DetachedCardWindow.tsx` renders by `cardId`, not by `placement`.

The real risk is that `openDetachedCardAt` resolves after native window creation/show, not after the detached React window has mounted and painted the card. The current code keeps a ghost visible while `openDetachedCardAt` is pending, but after the open promise resolves it immediately marks the card detached and removes the ghost. That assumes the detached window is already visibly rendering. Static inspection does not prove that assumption.

There is a separate persistence risk for newly created or recently edited cards: the console may not have flushed the latest card state before the detached window loads from the repository.

Evidence:

- `ConsoleWindow.tsx` calls `openDetachedCardAt` and only after that calls `detachCardAction`.
- `DetachedCardWindow.tsx` finds the card by `cardId` from its local store; it does not require `placement: 'detached'`.
- `NoteHelperStore.tsx` loads from repository on mount and then refreshes by storage event / polling.

Likely user-visible result:

- A short disappearance during drag-out.
- A detached window that opens but briefly shows loading or stale state.
- In slower persistence cases, newly created or recently edited card data may be missing or stale until the detached window refreshes state.

Confidence: medium. The gap is plausible, but the specific visible symptom needs runtime instrumentation.

### Finding 3: Click-to-open detached card has weaker failure handling than drag-out

The click path in `openCardFromClick` marks the card detached before opening the window:

- `detachCardAction(cardId, position)`
- `openDetachedCardAt(cardId, position.x, position.y)`

The returned promise is not awaited and there is no catch/revert path. If native open fails, the card can be removed from the console without a visible detached window.

The drag-out path has explicit catch handling that keeps the card in the console if opening fails. The click path does not.

Evidence:

- `ConsoleWindow.tsx` `openCardFromClick`.
- Existing tests cover drag-out open failure, but not click-to-open native failure.

Likely user-visible result:

- Card disappearance after clicking a card if the detached window fails to open or is blocked.

Confidence: high.

### Finding 4: Window z-order policy is inconsistent during drag

Detached card windows are created with `always_on_top(true)` in Rust. The UI also exposes a pin toggle that calls `setAlwaysOnTop(nextPinned)` from the detached card window.

This creates two competing concepts:

- Detached card windows are mechanically forced topmost when created/focused.
- User pin state starts as local React state `false`, but the native window may already be topmost.
- Toggling pin can set the native detached window non-topmost.

There is no explicit "raise/topmost while dragging, then restore previous pin state" behavior in the drag path.

Review also found two native-window details missing from the first draft:

- Detached card windows are owned by `main` via `owner(&main_window)`, which affects Windows z-order and lifecycle relative to the console independently from always-on-top.
- Newly created detached windows are shown but not explicitly focused in the create path, while existing-window paths do call `set_focus()`.

Evidence:

- `windows.rs` uses `builder.always_on_top(true)` for detached-card windows.
- `open_or_focus_at`, `prepare_detached_card`, and `show_detached_card_at` call `set_always_on_top(true)`.
- `windows.rs` sets detached cards as owned by `main`.
- `create_window(... visible: true)` shows new detached windows without an explicit `set_focus()`.
- `DetachedCardWindow.tsx` initializes `isPinned` to `false` and toggles native topmost state from there.

Likely user-visible result:

- The pin UI can be out of sync with native topmost state.
- A detached card can be moved under other windows after the user toggles pin off.
- Dragging does not guarantee that the card stays above desktop windows.

Confidence: high.

### Finding 5: Docking has a last-writer-wins persistence race

On drop over the console:

1. The detached window updates its own local state to save `placement: 'detached'` and the latest detached position.
2. The detached window emits `notehelper:detached-card-drop`.
3. Console calls `dockCardAtAction`, making the card `placement: 'slot'` locally.
4. Console immediately emits dock confirm to the detached window without first flushing the console state.
5. The detached window receives dock confirm, flushes its local detached snapshot, and closes.

This can let a detached-scoped save overwrite the console's docked placement. The repository merge layer currently makes this worse: `mergeDetachedCardState` writes the detached window's whole card snapshot back into storage and preserves only `currentNodeId` / `currentStageBlockId` from current storage. It does not protect console-owned fields such as `placement`, `sortOrder`, or `detachedPosition`.

Evidence:

- `DetachedCardWindow.tsx` calls `updateDetachedCardPositionAction` before emitting drop.
- `ConsoleWindow.tsx` emits dock confirm immediately after `dockCardAtAction`.
- `DetachedCardWindow.tsx` flushes state before closing on dock confirm.
- `dockCardAtAction` updates local state; persistence happens asynchronously in the store effect.
- `TauriSqliteRepository.mergeDetachedCardState` merges detached scoped saves by replacing the target card with the detached window's card snapshot except for stage/current-node fields.

Likely user-visible result:

- A card dropped into the console can briefly appear, then disappear again because storage reverts it to `placement: 'detached'`.
- The detached window may close, leaving the card not visible in the console.

Confidence: high. This is the highest-priority correctness issue found in review.

### Finding 6: Hit testing mixes async native origin refresh and DOM geometry on every move

The console converts DOM client rectangles into screen-space rectangles. During detached drag moves it refreshes native outer position before hit-testing.

This is correct in principle for a movable console window and DPI scaling, but expensive and timing-sensitive when done per move. It also means placeholder rendering can lag behind pointer movement.

Evidence:

- `ConsoleWindow.tsx` `toScreenRect`, `refreshWindowPhysicalOrigin`, `isPayloadOverCardList`, `getInsertIndex`.
- Tests explicitly verify refreshing physical window origin during drag.

Likely user-visible result:

- Placeholder flicker or lag.
- More main-window load during detached drag.

Confidence: high for complexity/performance risk, medium for direct symptom mapping.

## Working Hypotheses

1. The stutter is primarily caused by per-pointer-move async native calls and cross-window event traffic.
2. The drag-out disappearance is caused by non-atomic handoff between console representation and detached window readiness, plus lack of pre-open state flush for fresh data.
3. The drag-in disappearance is caused by detached scoped persistence overwriting console dock state.
4. The under-desktop issue is caused by inconsistent topmost/pin semantics, missing explicit focus for new detached windows, and lack of drag-time z-order enforcement.

## Proposed Fix Directions From Sub-Agents

### Direction A: Make detach handoff explicit and transactional

Introduce a detached-window ready event and keep transient handoff state outside persistent `placement`.

Expected behavior:

- Console flushes current state before opening the detached window when needed.
- Console keeps rendering a ghost or source placeholder until the detached window sends a "ready/rendered" event.
- Only after ready acknowledgement should the console remove the slot representation.
- If open or ready fails, revert to slot and remove the ghost.

This directly targets disappearance.

Sub-agent assessment: good for drag-out and click-to-open disappearance. It does not by itself fix drag-in persistence overwrite.

### Direction B: Reduce detached drag loop cost

Options:

- Throttle drag move event emission to animation frames.
- Avoid refreshing console native outer position on every drag move unless the console window itself moved.
- Send fewer drag move events: only when card rectangle changes enough to affect dock placeholder.
- Move some hit-testing into Rust if one command can provide cursor/window/card state more cheaply.

This targets stutter.

Sub-agent assessment: useful but should follow correctness fixes. It reduces lag but does not solve card disappearance.

### Direction C: Normalize z-order semantics

Separate "user pinned" from "temporarily raised while dragging".

Expected behavior:

- Detached card is raised/topmost on drag start.
- On drag end, restore previous user pin state.
- Pin button should initialize from actual native topmost state or persistent card/window preference.
- Opening/focusing should not permanently override user pin preference unless product requirements say detached cards are always topmost.
- New detached windows should be explicitly focused or raised after creation.
- `owner(&main_window)` should be treated as a deliberate product choice: keep it if cards belong to the console, remove it if cards should behave as independent desktop notes.

This targets under-desktop movement and pin mismatch.

Sub-agent assessment: needed for the layering bug. Requires deciding whether detached cards should be always topmost, topmost only while pinned, or topmost only while dragging.

### Direction D: Fix dock ordering and persistence ownership

On drop into console:

- Detached window should flush any pending local edits/position before emitting drop, or avoid saving `placement: 'detached'` as part of the drop close path.
- Console should call `dockCardAtAction`, then `await flushStateAction()`, then emit dock confirm.
- Detached window should close on confirm without flushing a stale detached snapshot.
- Repository merge guards should prevent detached-scoped saves from changing a card back to detached when current storage already says slot.

This targets disappearance during drag-in and the last-writer-wins race.

Sub-agent assessment: highest-priority correctness fix.

## Scheme Evaluation

| Scheme | Main idea | Fixes disappearance | Fixes stutter | Fixes z-order | Risk | Recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| A. Ready-based detach handoff | Wait for detached React ready before removing console ghost/card | Strong for drag-out/click-open | No | No | Medium: adds event protocol and timeout paths | Do after dock persistence fix |
| B. Drag-loop throttling/caching | Reduce cursor/window/event calls during detached drag | No direct fix | Strong | No | Medium: can break hit testing if origin cache invalidation is wrong | Do after correctness fixes |
| C. Explicit z-order policy | Separate user pin from temporary drag raise; focus new windows | No | No | Strong | Medium: native behavior varies on Windows with owned windows | Do with focused native tests |
| D. Dock persistence ownership | Console owns placement/sort; detached cannot re-detach after dock | Strong for drag-in | No | No | Medium-high: touches repository merge semantics | Do first |
| E. Test-only/document-only | Add diagnostics and tests before behavior changes | No runtime fix | No | No | Low | Use as first implementation step |

Recommended order:

1. Add failing tests for click-open failure and dock stale-save overwrite.
2. Implement Direction D to prevent drag-in disappearance/data race.
3. Implement click-open failure handling and pre-open flush.
4. Add detached-ready handoff for drag-out.
5. Normalize z-order semantics.
6. Optimize detached drag move loop.

## Suggested Verification

Add tests for:

- Click-to-open failure keeps card in console.
- Detached window does not remove console ghost until ready event.
- Dock confirm is emitted only after console flush resolves.
- Detached stale flush after console dock cannot re-detach the card.
- Drag start temporarily raises detached card, drag end restores previous pin state.
- New detached windows are explicitly focused or raised according to the chosen native policy.
- Detached drag move throttling/coalescing emits bounded move events under rapid pointer movement.

Add runtime diagnostics for one manual reproduction pass:

- Timestamp `pointerdown`, first threshold crossing, `openDetachedCardAt` start/end, detached window mounted, detached window first rendered, `detachCardAction`.
- Timestamp detached move loop iterations and event emissions.
- Timestamp console drag-move handler entry, origin refresh end, placeholder render state update.

## Open Questions

- Should detached cards always be above all desktop windows, or only while dragging / when pinned?
- Is click on a console card intended to detach immediately, or should dragging be the only detach gesture?
- Should detached card position be persisted continuously during drag or only on pointer up?
- Should the console window be allowed to move while a detached card is being dragged over it?
