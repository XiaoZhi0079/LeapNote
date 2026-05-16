# Card Dock Drag Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build desktop App card drag-out/drag-back behavior with cross-window dock hit testing, dynamic placeholder insertion, and persistent card ordering.

**Architecture:** Domain state gets a persistent `Card.sortOrder` and a pure `dockCardAt` reorder mutation. The console window owns dock hit testing and placeholder rendering, while detached card windows own pointer-driven native window movement and communicate through a small `windowBridge` event API.

**Tech Stack:** React 18, TypeScript, Vite, Vitest, Testing Library, Tauri 2 window/event APIs, Rust capability config.

---

## File Structure

- Modify `src/domain/types.ts`: add `sortOrder` to `Card`.
- Modify `src/domain/mutations.ts`: add card ordering helpers and `dockCardAt`; set `sortOrder` on new cards; preserve it on detach.
- Modify `src/domain/mutations.test.ts`: add focused ordering tests and update Card fixtures to include `sortOrder`.
- Modify `src/domain/selectors.ts`: expose ordered slot cards so UI code does not duplicate sort rules.
- Modify `src/app/NoteHelperStore.tsx`: expose `dockCardAtAction`.
- Modify `src/app/windowBridge.ts`: add Tauri bridge functions for pointer-driven detached-card dragging and typed cross-window dock events.
- Modify `src/components/console/ConsoleWindow.tsx`: measure dock area, listen for detached drag events, render placeholder, and commit dock drops.
- Modify `src/components/console/ConsoleWindow.test.tsx`: cover placeholder and dock commit behavior.
- Modify `src/components/detached-card/DetachedCardWindow.tsx`: replace native drag-region dragging with self-managed pointer dragging for the card body.
- Modify `src/components/detached-card/DetachedCardWindow.test.tsx`: cover drag bridge calls and button exclusions.
- Modify `src/styles/console.css`: add dock-over and placeholder styles.
- Modify `src/styles/detached-card.css`: ensure detached card is draggable without `data-tauri-drag-region`.
- Modify `src-tauri/capabilities/default.json`: add window permissions for position, cursor position, and event exchange when desktop verification reports missing permissions.

## Task 1: Domain Ordering And Dock Mutation

**Files:**
- Modify: `src/domain/types.ts`
- Modify: `src/domain/mutations.ts`
- Modify: `src/domain/selectors.ts`
- Test: `src/domain/mutations.test.ts`

- [ ] **Step 1: Write failing tests for persistent ordering**

Add these tests near the existing `detachCard` test in `src/domain/mutations.test.ts`:

```ts
import { createCard, detachCard, dockCardAt, searchCards } from './mutations';

test('creates cards with increasing sort order', () => {
  const first = createCard({ cards: [], nodes: [], edges: [] }, {
    id: 'card_1',
    title: 'A',
    goal: 'A',
    now: '2026-05-16T10:00:00.000Z'
  });
  const second = createCard(first, {
    id: 'card_2',
    title: 'B',
    goal: 'B',
    now: '2026-05-16T10:01:00.000Z'
  });

  expect(second.cards.map((card) => card.sortOrder)).toEqual([1000, 2000]);
});

test('docks a detached card at the requested slot index and persists order', () => {
  const state = {
    cards: [
      cardFixture('card_1', 'A', 'slot', 1000),
      cardFixture('card_2', 'B', 'slot', 2000),
      cardFixture('card_3', 'C', 'detached', 3000)
    ],
    nodes: [],
    edges: []
  };

  const docked = dockCardAt(state, 'card_3', 1, '2026-05-16T11:00:00.000Z');

  expect(docked.cards.map((card) => [card.id, card.placement, card.sortOrder])).toEqual([
    ['card_1', 'slot', 1000],
    ['card_3', 'slot', 2000],
    ['card_2', 'slot', 3000]
  ]);
});

test('docks old cards without sortOrder using current array order', () => {
  const state = {
    cards: [
      { ...cardFixture('card_1', 'A', 'slot', 1000), sortOrder: undefined },
      { ...cardFixture('card_2', 'B', 'detached', 2000), sortOrder: undefined },
      { ...cardFixture('card_3', 'C', 'slot', 3000), sortOrder: undefined }
    ],
    nodes: [],
    edges: []
  } as unknown as NoteHelperState;

  const docked = dockCardAt(state, 'card_2', 1, '2026-05-16T12:00:00.000Z');

  expect(docked.cards.map((card) => [card.id, card.placement, card.sortOrder])).toEqual([
    ['card_1', 'slot', 1000],
    ['card_2', 'slot', 2000],
    ['card_3', 'slot', 3000]
  ]);
});
```

Add this helper inside `src/domain/mutations.test.ts`:

```ts
const cardFixture = (
  id: string,
  goal: string,
  placement: CardPlacement = 'slot',
  sortOrder = 1000
): Card => ({
  id,
  title: goal,
  goal,
  status: 'active',
  colorStatus: 'active',
  placement,
  sortOrder,
  currentNodeId: null,
  createdAt: '2026-05-16T00:00:00.000Z',
  updatedAt: '2026-05-16T00:00:00.000Z',
  sync: {
    deviceId: null,
    revision: 1,
    updatedAt: '2026-05-16T00:00:00.000Z',
    deletedAt: null
  }
});
```

- [ ] **Step 2: Run the focused domain tests and verify they fail**

Run:

```bash
npm run test -- src/domain/mutations.test.ts
```

Expected: FAIL because `dockCardAt` and `Card.sortOrder` do not exist.

- [ ] **Step 3: Add `sortOrder` to the Card type**

In `src/domain/types.ts`, update `Card`:

```ts
export type Card = {
  id: string;
  title: string;
  goal: string;
  status: CardStatus;
  colorStatus: ColorStatus;
  placement?: CardPlacement;
  sortOrder: number;
  currentNodeId: string | null;
  createdAt: string;
  updatedAt: string;
  sync: SyncMeta;
};
```

- [ ] **Step 4: Implement ordering helpers and `dockCardAt`**

In `src/domain/mutations.ts`, add the helper functions below `retentionMs`:

```ts
const sortOrderStep = 1000;

const cardSortOrder = (card: Card, fallbackIndex: number): number => card.sortOrder ?? (fallbackIndex + 1) * sortOrderStep;

const withNormalizedCardOrder = (cards: Card[]): Card[] =>
  cards.map((card, index) => ({
    ...card,
    sortOrder: cardSortOrder(card, index)
  }));

const orderedSlotCards = (cards: Card[]): Card[] =>
  withNormalizedCardOrder(cards)
    .filter((card) => card.sync.deletedAt === null && card.placement !== 'detached')
    .sort((a, b) => a.sortOrder - b.sortOrder);

const nextCardSortOrder = (cards: Card[]): number => {
  const normalized = withNormalizedCardOrder(cards);
  if (normalized.length === 0) return sortOrderStep;
  return Math.max(...normalized.map((card) => card.sortOrder)) + sortOrderStep;
};
```

Update `createCard` so the created card includes:

```ts
sortOrder: nextCardSortOrder(state.cards),
```

Add this exported mutation after `detachCard`:

```ts
export const dockCardAt = (
  state: NoteHelperState,
  cardId: string,
  insertIndex: number,
  now: string
): NoteHelperState => {
  const normalizedCards = withNormalizedCardOrder(state.cards);
  const target = normalizedCards.find((card) => card.id === cardId);
  if (!target || target.sync.deletedAt !== null) return { ...state, cards: normalizedCards };

  const slotCards = orderedSlotCards(normalizedCards).filter((card) => card.id !== cardId);
  const boundedIndex = Math.max(0, Math.min(insertIndex, slotCards.length));
  const nextSlotCards = [
    ...slotCards.slice(0, boundedIndex),
    { ...target, placement: 'slot' as const },
    ...slotCards.slice(boundedIndex)
  ];
  const orderById = new Map(nextSlotCards.map((card, index) => [card.id, (index + 1) * sortOrderStep]));

  return {
    ...state,
    cards: normalizedCards
      .map((card) => {
        const nextSortOrder = orderById.get(card.id);
        if (nextSortOrder === undefined) return card;
        return {
          ...card,
          placement: card.id === cardId ? 'slot' : card.placement,
          sortOrder: nextSortOrder,
          updatedAt: now,
          sync: touchSync(card.sync, now)
        };
      })
      .sort((a, b) => cardSortOrder(a, 0) - cardSortOrder(b, 0))
  };
};
```

- [ ] **Step 5: Add ordered slot selector**

In `src/domain/selectors.ts`, add imports and selector:

```ts
import type { Card, NoteHelperState, BoardNode, BoardEdge } from './types';

const sortOrderStep = 1000;

export const getCardSortOrder = (card: Card, fallbackIndex: number): number =>
  card.sortOrder ?? (fallbackIndex + 1) * sortOrderStep;

export const getSlotCardsInOrder = (state: NoteHelperState): Card[] =>
  state.cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => card.sync.deletedAt === null && card.placement !== 'detached')
    .sort((a, b) => getCardSortOrder(a.card, a.index) - getCardSortOrder(b.card, b.index))
    .map(({ card, index }) => ({
      ...card,
      sortOrder: getCardSortOrder(card, index)
    }));
```

Keep the existing `getCard`, `getNodesForCard`, `getEdgesForCard`, `getCurrentNode`, and `getCurrentStageText` exports.

- [ ] **Step 6: Update existing test fixtures**

Any `Card` fixture in `src/domain/mutations.test.ts`, `src/components/detached-card/DetachedCardWindow.test.tsx`, and other TypeScript tests must include:

```ts
sortOrder: 1000,
```

Use `2000`, `3000`, and so on for multi-card fixtures.

- [ ] **Step 7: Run tests and commit**

Run:

```bash
npm run test -- src/domain/mutations.test.ts
```

Expected: PASS.

Commit:

```bash
git add src/domain/types.ts src/domain/mutations.ts src/domain/selectors.ts src/domain/mutations.test.ts src/components/detached-card/DetachedCardWindow.test.tsx
git commit -m "添加卡片持久排序与收回变更"
```

## Task 2: Store Action And Bridge Event API

**Files:**
- Modify: `src/app/NoteHelperStore.tsx`
- Modify: `src/app/windowBridge.ts`
- Test: `src/app/windowBridge.test.ts`

- [ ] **Step 1: Write failing store and bridge tests**

In `src/app/windowBridge.test.ts`, add tests for browser no-op behavior so the bridge remains safe in jsdom:

```ts
import {
  emitDetachedCardDragMove,
  emitDetachedCardDrop,
  moveCurrentWindowTo,
  onDetachedCardDockConfirm,
  onDetachedCardDragMove,
  onDetachedCardDrop
} from './windowBridge';

test('drag bridge APIs are safe without Tauri internals', async () => {
  await expect(moveCurrentWindowTo(10, 20)).resolves.toBe(false);
  await expect(emitDetachedCardDragMove({ cardId: 'card_1', screenX: 10, screenY: 20, height: 54 })).resolves.toBe(false);
  await expect(emitDetachedCardDrop({ cardId: 'card_1', screenX: 10, screenY: 20 })).resolves.toBe(false);
});

test('drag bridge listeners return no-op unlisteners without Tauri internals', async () => {
  const unlistenMove = await onDetachedCardDragMove(() => undefined);
  const unlistenDrop = await onDetachedCardDrop(() => undefined);
  const unlistenConfirm = await onDetachedCardDockConfirm(() => undefined);

  expect(() => unlistenMove()).not.toThrow();
  expect(() => unlistenDrop()).not.toThrow();
  expect(() => unlistenConfirm()).not.toThrow();
});
```

- [ ] **Step 2: Run bridge tests and verify they fail**

Run:

```bash
npm run test -- src/app/windowBridge.test.ts
```

Expected: FAIL because the bridge functions do not exist.

- [ ] **Step 3: Expose `dockCardAtAction` in the store**

In `src/app/NoteHelperStore.tsx`, import `dockCardAt`:

```ts
import {
  createCard,
  createEdge,
  createNode,
  detachCard,
  dockCardAt,
  deleteEdge,
  deleteNode,
  markCurrentNode,
  moveCardToTrash,
  permanentlyDeleteAllTrashedCards,
  permanentlyDeleteTrashedCard,
  permanentlyDeleteTrashedCards,
  restoreAllTrashedCards,
  restoreCard,
  updateCard,
  updateEdge,
  updateNode
} from '../domain/mutations';
```

Add to `StoreContextValue`:

```ts
dockCardAtAction(cardId: string, insertIndex: number): void;
```

Add to the memoized value:

```ts
dockCardAtAction(cardId, insertIndex) {
  setState((current) => dockCardAt(current, cardId, insertIndex, now()));
},
```

- [ ] **Step 4: Add typed Tauri bridge functions**

In `src/app/windowBridge.ts`, extend the window imports:

```ts
import {
  cursorPosition,
  getCurrentWindow,
  PhysicalPosition
} from '@tauri-apps/api/window';
import { emit, listen } from '@tauri-apps/api/event';
```

Add these event types:

```ts
export type DetachedCardDragMovePayload = {
  cardId: string;
  screenX: number;
  screenY: number;
  height: number;
};

export type DetachedCardDropPayload = {
  cardId: string;
  screenX: number;
  screenY: number;
};

export type DetachedCardDockConfirmPayload = {
  cardId: string;
};

const dragMoveEvent = 'notehelper:detached-card-drag-move';
const dragDropEvent = 'notehelper:detached-card-drop';
const dockConfirmEvent = 'notehelper:detached-card-dock-confirm';

type Unlisten = () => void;
```

Add bridge functions:

```ts
export const getCursorScreenPosition = async (): Promise<{ x: number; y: number } | null> => {
  if (!hasTauri()) return null;
  const position = await cursorPosition();
  return { x: position.x, y: position.y };
};

export const getCurrentWindowOuterPosition = async (): Promise<{ x: number; y: number } | null> => {
  if (!hasTauri()) return null;
  const position = await getCurrentWindow().outerPosition();
  return { x: position.x, y: position.y };
};

export const moveCurrentWindowTo = async (x: number, y: number): Promise<boolean> => {
  if (!hasTauri()) return false;
  await getCurrentWindow().setPosition(new PhysicalPosition(x, y));
  return true;
};

export const emitDetachedCardDragMove = async (payload: DetachedCardDragMovePayload): Promise<boolean> => {
  if (!hasTauri()) return false;
  await emit(dragMoveEvent, payload);
  return true;
};

export const emitDetachedCardDrop = async (payload: DetachedCardDropPayload): Promise<boolean> => {
  if (!hasTauri()) return false;
  await emit(dragDropEvent, payload);
  return true;
};

export const emitDetachedCardDockConfirm = async (payload: DetachedCardDockConfirmPayload): Promise<boolean> => {
  if (!hasTauri()) return false;
  await emit(dockConfirmEvent, payload);
  return true;
};

export const onDetachedCardDragMove = async (
  handler: (payload: DetachedCardDragMovePayload) => void
): Promise<Unlisten> => {
  if (!hasTauri()) return () => undefined;
  return listen<DetachedCardDragMovePayload>(dragMoveEvent, (event) => handler(event.payload));
};

export const onDetachedCardDrop = async (
  handler: (payload: DetachedCardDropPayload) => void
): Promise<Unlisten> => {
  if (!hasTauri()) return () => undefined;
  return listen<DetachedCardDropPayload>(dragDropEvent, (event) => handler(event.payload));
};

export const onDetachedCardDockConfirm = async (
  handler: (payload: DetachedCardDockConfirmPayload) => void
): Promise<Unlisten> => {
  if (!hasTauri()) return () => undefined;
  return listen<DetachedCardDockConfirmPayload>(dockConfirmEvent, (event) => handler(event.payload));
};
```

Keep `PhysicalPosition` in the import because `moveCurrentWindowTo` receives screen coordinates.

- [ ] **Step 5: Run tests and commit**

Run:

```bash
npm run test -- src/app/windowBridge.test.ts
npm run build
```

Expected: both PASS.

Commit:

```bash
git add src/app/NoteHelperStore.tsx src/app/windowBridge.ts src/app/windowBridge.test.ts
git commit -m "添加卡片拖拽窗口桥接"
```

## Task 3: Console Dock Detection And Placeholder

**Files:**
- Modify: `src/components/console/ConsoleWindow.tsx`
- Modify: `src/components/console/ConsoleWindow.test.tsx`
- Modify: `src/styles/console.css`

- [ ] **Step 1: Write failing console dock tests**

In `src/components/console/ConsoleWindow.test.tsx`, add:

```ts
test('shows a dock placeholder when a detached card drags over the list', async () => {
  localStorage.clear();
  render(
    <NoteHelperStoreProvider>
      <ConsoleWindow />
    </NoteHelperStoreProvider>
  );

  await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
  await userEvent.type(screen.getByLabelText('目标'), '第一张');
  await userEvent.click(screen.getByRole('button', { name: '保存' }));

  const list = document.querySelector('.card-list') as HTMLElement;
  list.getBoundingClientRect = () => ({
    x: 0,
    y: 50,
    left: 0,
    top: 50,
    right: 300,
    bottom: 200,
    width: 300,
    height: 150,
    toJSON: () => ({})
  } as DOMRect);

  window.dispatchEvent(new CustomEvent('notehelper:test-detached-card-drag-move', {
    detail: { cardId: 'card_external', screenX: 80, screenY: 90, height: 54 }
  }));

  expect(document.querySelector('.dock-placeholder')).toBeInTheDocument();
  expect(list).toHaveClass('is-dock-over');
});
```

Add a second test:

```ts
test('docks a dropped detached card into the list order', async () => {
  localStorage.clear();
  const state: NoteHelperState = {
    cards: [
      cardFixture('card_1', '第一张', 'slot', 1000),
      cardFixture('card_2', '第二张', 'slot', 2000),
      cardFixture('card_3', '拖回卡', 'detached', 3000)
    ],
    nodes: [],
    edges: []
  };
  localStorage.setItem('notehelper.state', JSON.stringify(state));

  render(
    <NoteHelperStoreProvider>
      <ConsoleWindow />
    </NoteHelperStoreProvider>
  );

  expect(await screen.findByText('第一张')).toBeInTheDocument();

  const list = document.querySelector('.card-list') as HTMLElement;
  list.getBoundingClientRect = () => ({
    x: 0,
    y: 50,
    left: 0,
    top: 50,
    right: 300,
    bottom: 300,
    width: 300,
    height: 250,
    toJSON: () => ({})
  } as DOMRect);

  const cards = Array.from(document.querySelectorAll('.console-card')) as HTMLElement[];
  cards[0].getBoundingClientRect = () => ({
    x: 0,
    y: 70,
    left: 0,
    top: 70,
    right: 300,
    bottom: 124,
    width: 300,
    height: 54,
    toJSON: () => ({})
  } as DOMRect);
  cards[1].getBoundingClientRect = () => ({
    x: 0,
    y: 130,
    left: 0,
    top: 130,
    right: 300,
    bottom: 184,
    width: 300,
    height: 54,
    toJSON: () => ({})
  } as DOMRect);

  window.dispatchEvent(new CustomEvent('notehelper:test-detached-card-drag-move', {
    detail: { cardId: 'card_3', screenX: 80, screenY: 120, height: 54 }
  }));
  window.dispatchEvent(new CustomEvent('notehelper:test-detached-card-drop', {
    detail: { cardId: 'card_3', screenX: 80, screenY: 120 }
  }));

  expect(await screen.findByText('拖回卡')).toBeInTheDocument();
});
```

Copy the `cardFixture` helper from Task 1 into this test file and import `Card`, `CardPlacement`, and `NoteHelperState`.

- [ ] **Step 2: Run console tests and verify they fail**

Run:

```bash
npm run test -- src/components/console/ConsoleWindow.test.tsx
```

Expected: FAIL because dock event handling and placeholder rendering do not exist.

- [ ] **Step 3: Use ordered slot cards in the console**

In `src/components/console/ConsoleWindow.tsx`, import:

```ts
import {
  emitDetachedCardDockConfirm,
  onDetachedCardDragMove,
  onDetachedCardDrop
} from '../../app/windowBridge';
import { getSlotCardsInOrder, getCurrentStageText } from '../../domain/selectors';
```

Update the store destructuring:

```ts
dockCardAtAction,
```

Replace the `cards` memo with:

```ts
const cards = useMemo(
  () => searchCards({ ...state, cards: getSlotCardsInOrder(state) }, query),
  [state, query]
);
```

- [ ] **Step 4: Add dock drag state**

Add state and refs near the existing drag refs:

```ts
type DockDragState = {
  cardId: string;
  insertIndex: number;
  placeholderHeight: number;
  isOver: boolean;
};

const cardListRef = useRef<HTMLDivElement | null>(null);
const dockDragRef = useRef<DockDragState | null>(null);
const [dockDragState, setDockDragState] = useState<DockDragState | null>(null);
```

Add helper functions inside `ConsoleWindow`:

```ts
const pointInRect = (x: number, y: number, rect: DOMRect): boolean =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

const calculateDockInsertIndex = (screenY: number): number => {
  const cardElements = Array.from(cardListRef.current?.querySelectorAll('.console-card') ?? []) as HTMLElement[];
  for (let index = 0; index < cardElements.length; index += 1) {
    const rect = cardElements[index].getBoundingClientRect();
    const midpoint = rect.top + rect.height / 2;
    if (screenY < midpoint) return index;
  }
  return cardElements.length;
};

const updateDockDrag = (cardId: string, screenX: number, screenY: number, height: number) => {
  const dockRect = cardListRef.current?.getBoundingClientRect();
  if (!dockRect || !pointInRect(screenX, screenY, dockRect)) {
    dockDragRef.current = null;
    setDockDragState(null);
    return;
  }
  const nextDockState = {
    cardId,
    insertIndex: calculateDockInsertIndex(screenY),
    placeholderHeight: height,
    isOver: true
  };
  dockDragRef.current = nextDockState;
  setDockDragState(nextDockState);
};

const commitDockDrop = async (cardId: string, screenX: number, screenY: number) => {
  const dockRect = cardListRef.current?.getBoundingClientRect();
  const currentDock = dockDragRef.current;
  if (!dockRect || !currentDock || currentDock.cardId !== cardId || !pointInRect(screenX, screenY, dockRect)) {
    dockDragRef.current = null;
    setDockDragState(null);
    return;
  }
  dockCardAtAction(cardId, currentDock.insertIndex);
  dockDragRef.current = null;
  setDockDragState(null);
  await emitDetachedCardDockConfirm({ cardId });
};
```

- [ ] **Step 5: Wire bridge listeners**

Add this effect in `ConsoleWindow`:

```ts
useEffect(() => {
  let isMounted = true;
  let unlistenMove: (() => void) | undefined;
  let unlistenDrop: (() => void) | undefined;

  const setup = async () => {
    unlistenMove = await onDetachedCardDragMove((payload) => {
      if (!isMounted) return;
      updateDockDrag(payload.cardId, payload.screenX, payload.screenY, payload.height);
    });
    unlistenDrop = await onDetachedCardDrop((payload) => {
      if (!isMounted) return;
      void commitDockDrop(payload.cardId, payload.screenX, payload.screenY);
    });
  };

  void setup();

  const testMove = (event: Event) => {
    const payload = (event as CustomEvent).detail as { cardId: string; screenX: number; screenY: number; height: number };
    updateDockDrag(payload.cardId, payload.screenX, payload.screenY, payload.height);
  };
  const testDrop = (event: Event) => {
    const payload = (event as CustomEvent).detail as { cardId: string; screenX: number; screenY: number };
    void commitDockDrop(payload.cardId, payload.screenX, payload.screenY);
  };
  window.addEventListener('notehelper:test-detached-card-drag-move', testMove);
  window.addEventListener('notehelper:test-detached-card-drop', testDrop);

  return () => {
    isMounted = false;
    unlistenMove?.();
    unlistenDrop?.();
    window.removeEventListener('notehelper:test-detached-card-drag-move', testMove);
    window.removeEventListener('notehelper:test-detached-card-drop', testDrop);
  };
}, [dockCardAtAction]);
```

- [ ] **Step 6: Render placeholder**

Change the list wrapper:

```tsx
<div
  className={`console-view card-list ${dockDragState?.isOver ? 'is-dock-over' : ''}`}
  ref={cardListRef}
>
```

Render the placeholder before the card whose index matches:

```tsx
{cards.map((card, index) => {
  const currentStage = getCurrentStageText(state, card.id);
  return (
    <Fragment key={card.id}>
      {dockDragState?.insertIndex === index && (
        <div className="dock-placeholder" style={{ height: dockDragState.placeholderHeight }} />
      )}
      <article
        className={`console-card ${index === 0 ? 'is-selected' : ''} ${
          dragState?.cardId === card.id ? 'is-dragging-origin' : ''
        } ${recalledCardId === card.id ? 'is-recalled' : ''}`}
        onPointerDown={(event) => startCardDrag(card.id, card.goal, currentStage, event)}
        onPointerMove={moveCardDrag}
        onPointerUp={finishCardDrag}
        onPointerCancel={cancelCardDrag}
      >
        <span className={`status-dot status-${card.colorStatus}`} />
        <button
          className="console-card-text"
          type="button"
          onClick={() => openCardFromClick(card.id)}
        >
          <strong>{card.goal}</strong>
          <span>当前阶段：{currentStage}</span>
        </button>
        <div className="console-card-actions">
          <button aria-label="打开画板" type="button" onClick={() => void openBoard(card.id)}>
            <PanelTopOpen size={16} />
          </button>
          <button aria-label="删除卡片" type="button" onClick={() => trashCardAction(card.id)}>
            <Trash2 size={16} />
          </button>
        </div>
      </article>
    </Fragment>
  );
})}
{dockDragState?.insertIndex === cards.length && (
  <div className="dock-placeholder" style={{ height: dockDragState.placeholderHeight }} />
)}
```

Import `Fragment` from React:

```ts
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
```

- [ ] **Step 7: Add dock styles**

In `src/styles/console.css`, add:

```css
.card-list.is-dock-over {
  outline: 2px dashed rgba(20, 184, 166, 0.5);
  outline-offset: 4px;
  border-radius: 14px;
}

.dock-placeholder {
  height: 54px;
  border: 2px dashed rgba(20, 184, 166, 0.62);
  border-radius: 12px;
  background: rgba(20, 184, 166, 0.08);
  box-sizing: border-box;
}
```

- [ ] **Step 8: Run tests and commit**

Run:

```bash
npm run test -- src/components/console/ConsoleWindow.test.tsx
```

Expected: PASS.

Commit:

```bash
git add src/components/console/ConsoleWindow.tsx src/components/console/ConsoleWindow.test.tsx src/styles/console.css
git commit -m "实现控制台拖回占位逻辑"
```

## Task 4: Detached Card Self-Managed Dragging

**Files:**
- Modify: `src/components/detached-card/DetachedCardWindow.tsx`
- Modify: `src/components/detached-card/DetachedCardWindow.test.tsx`
- Modify: `src/styles/detached-card.css`

- [ ] **Step 1: Write failing detached-card drag tests**

Mock bridge functions in `src/components/detached-card/DetachedCardWindow.test.tsx`:

```ts
vi.mock('../../app/windowBridge', async () => {
  const actual = await vi.importActual<typeof import('../../app/windowBridge')>('../../app/windowBridge');
  return {
    ...actual,
    getCursorScreenPosition: vi.fn(),
    getCurrentWindowOuterPosition: vi.fn(),
    moveCurrentWindowTo: vi.fn(),
    emitDetachedCardDragMove: vi.fn(),
    emitDetachedCardDrop: vi.fn(),
    onDetachedCardDockConfirm: vi.fn(async () => () => undefined),
    closeCurrentWindow: vi.fn()
  };
});
```

Add imports:

```ts
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  emitDetachedCardDragMove,
  emitDetachedCardDrop,
  getCurrentWindowOuterPosition,
  getCursorScreenPosition,
  moveCurrentWindowTo
} from '../../app/windowBridge';
import { vi } from 'vitest';
```

Add test:

```ts
test('moves the native detached window and emits drag events from card body drag', async () => {
  localStorage.clear();
  localStorage.setItem('notehelper.state', JSON.stringify(detachedStateFixture()));
  vi.mocked(getCurrentWindowOuterPosition).mockResolvedValue({ x: 300, y: 200 });
  vi.mocked(getCursorScreenPosition)
    .mockResolvedValueOnce({ x: 320, y: 220 })
    .mockResolvedValueOnce({ x: 360, y: 260 })
    .mockResolvedValueOnce({ x: 360, y: 260 });
  vi.mocked(moveCurrentWindowTo).mockResolvedValue(true);
  vi.mocked(emitDetachedCardDragMove).mockResolvedValue(true);
  vi.mocked(emitDetachedCardDrop).mockResolvedValue(true);

  render(
    <NoteHelperStoreProvider>
      <DetachedCardWindow cardId="card_1" />
    </NoteHelperStoreProvider>
  );

  const card = await screen.findByText('完成产品公测发布');
  const article = card.closest('article') as HTMLElement;

  fireEvent.pointerDown(article, { button: 0, pointerId: 1 });
  await waitFor(() => expect(getCurrentWindowOuterPosition).toHaveBeenCalled());
  fireEvent.pointerMove(article, { pointerId: 1 });
  await waitFor(() => expect(moveCurrentWindowTo).toHaveBeenCalled());
  fireEvent.pointerUp(article, { pointerId: 1 });

  expect(moveCurrentWindowTo).toHaveBeenCalledWith(340, 240);
  expect(emitDetachedCardDragMove).toHaveBeenCalledWith({
    cardId: 'card_1',
    screenX: 360,
    screenY: 260,
    height: 54
  });
  expect(emitDetachedCardDrop).toHaveBeenCalledWith({
    cardId: 'card_1',
    screenX: 360,
    screenY: 260
  });
});

test('does not start detached dragging from action buttons', async () => {
  localStorage.clear();
  localStorage.setItem('notehelper.state', JSON.stringify(detachedStateFixture()));

  render(
    <NoteHelperStoreProvider>
      <DetachedCardWindow cardId="card_1" />
    </NoteHelperStoreProvider>
  );

  const pinButton = await screen.findByRole('button', { name: '置顶' });
  fireEvent.pointerDown(pinButton, { button: 0, pointerId: 2 });

  expect(getCurrentWindowOuterPosition).not.toHaveBeenCalled();
});
```

Create `detachedStateFixture()` by moving the existing inline state fixture into a function and adding `sortOrder: 1000` to the card.

- [ ] **Step 2: Run detached-card tests and verify they fail**

Run:

```bash
npm run test -- src/components/detached-card/DetachedCardWindow.test.tsx
```

Expected: FAIL because detached self-managed dragging does not exist.

- [ ] **Step 3: Implement detached drag state**

In `src/components/detached-card/DetachedCardWindow.tsx`, update imports:

```ts
import { ArrowLeft, PanelTopOpen, Pin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  closeCurrentWindow,
  emitDetachedCardDragMove,
  emitDetachedCardDrop,
  getCurrentWindowOuterPosition,
  getCursorScreenPosition,
  markCardRecalled,
  onDetachedCardDockConfirm,
  openBoard,
  openConsole,
  setAlwaysOnTop
} from '../../app/windowBridge';
```

Add drag state type:

```ts
type DetachedDragState = {
  pointerId: number;
  offsetX: number;
  offsetY: number;
};
```

Inside the component:

```ts
const dragRef = useRef<DetachedDragState | null>(null);
const articleRef = useRef<HTMLElement | null>(null);
```

- [ ] **Step 4: Listen for dock confirmation**

Add effect:

```ts
useEffect(() => {
  let unlisten: (() => void) | undefined;
  let isMounted = true;

  const setup = async () => {
    unlisten = await onDetachedCardDockConfirm((payload) => {
      if (!isMounted || payload.cardId !== cardId) return;
      void closeCurrentWindow();
    });
  };

  void setup();

  return () => {
    isMounted = false;
    unlisten?.();
  };
}, [cardId]);
```

- [ ] **Step 5: Implement pointer handlers**

Add handlers before `togglePin`:

```ts
const startDetachedDrag = async (event: React.PointerEvent<HTMLElement>) => {
  if (event.button !== 0 || (event.target as HTMLElement).closest('.console-card-actions button')) return;
  const cursor = await getCursorScreenPosition();
  const windowPosition = await getCurrentWindowOuterPosition();
  if (!cursor || !windowPosition) return;

  event.currentTarget.setPointerCapture?.(event.pointerId);
  dragRef.current = {
    pointerId: event.pointerId,
    offsetX: cursor.x - windowPosition.x,
    offsetY: cursor.y - windowPosition.y
  };
};

const moveDetachedDrag = async (event: React.PointerEvent<HTMLElement>) => {
  const drag = dragRef.current;
  if (!drag || drag.pointerId !== event.pointerId) return;
  const cursor = await getCursorScreenPosition();
  if (!cursor) return;
  const moved = await moveCurrentWindowTo(cursor.x - drag.offsetX, cursor.y - drag.offsetY);
  if (!moved) {
    dragRef.current = null;
    return;
  }
  await emitDetachedCardDragMove({
    cardId,
    screenX: cursor.x,
    screenY: cursor.y,
    height: articleRef.current?.getBoundingClientRect().height ?? 54
  });
};

const finishDetachedDrag = async (event: React.PointerEvent<HTMLElement>) => {
  const drag = dragRef.current;
  if (!drag || drag.pointerId !== event.pointerId) return;
  event.currentTarget.releasePointerCapture?.(event.pointerId);
  dragRef.current = null;
  const cursor = await getCursorScreenPosition();
  if (!cursor) return;
  await emitDetachedCardDrop({ cardId, screenX: cursor.x, screenY: cursor.y });
};

const cancelDetachedDrag = (event: React.PointerEvent<HTMLElement>) => {
  const drag = dragRef.current;
  if (!drag || drag.pointerId !== event.pointerId) return;
  event.currentTarget.releasePointerCapture?.(event.pointerId);
  dragRef.current = null;
};
```

- [ ] **Step 6: Replace native drag-region handlers**

Update the `<article>`:

```tsx
<article
  className="console-card detached-card"
  ref={articleRef}
  onPointerDown={startDetachedDrag}
  onPointerMove={(event) => {
    void moveDetachedDrag(event);
  }}
  onPointerUp={(event) => {
    void finishDetachedDrag(event);
  }}
  onPointerCancel={cancelDetachedDrag}
>
```

Remove `data-tauri-drag-region`, `onMouseDown`, and `startDraggingCurrentWindow` import from this component.

- [ ] **Step 7: Keep action buttons clickable**

Keep the existing action buttons unchanged except for the `收回` button. It must still call:

```ts
markCardRecalled(card.id);
void openConsole();
```

This retains the existing fallback behavior.

- [ ] **Step 8: Run tests and commit**

Run:

```bash
npm run test -- src/components/detached-card/DetachedCardWindow.test.tsx
```

Expected: PASS.

Commit:

```bash
git add src/components/detached-card/DetachedCardWindow.tsx src/components/detached-card/DetachedCardWindow.test.tsx src/styles/detached-card.css
git commit -m "实现浮动卡片自管拖动"
```

## Task 5: Permissions, Build, And Desktop Verification

**Files:**
- Review: `src-tauri/capabilities/default.json`
- Review: `src/app/windowBridge.ts`

- [ ] **Step 1: Run build to expose Tauri API permission or TypeScript issues**

Run:

```bash
npm run build
```

Expected: PASS. If it fails on unused imports, remove the unused imports and rerun.

- [ ] **Step 2: Run Rust check**

Run:

```bash
cargo check
```

Expected: PASS. If Tauri capability generation reports missing permissions at desktop runtime, update `src-tauri/capabilities/default.json`.

- [ ] **Step 3: Add window permissions only if required**

If desktop runtime rejects window position/cursor APIs, extend the permissions list in `src-tauri/capabilities/default.json`:

```json
[
  "core:default",
  "core:window:allow-start-dragging",
  "core:window:allow-outer-position",
  "core:window:allow-set-position",
  "core:window:allow-cursor-position",
  "core:event:allow-emit",
  "core:event:allow-listen",
  "opener:default",
  "sql:allow-load",
  "sql:allow-select",
  "sql:allow-execute"
]
```

Run:

```bash
npm run build
cargo check
```

Expected: both PASS.

- [ ] **Step 4: Run the full test suite**

Run:

```bash
npm run test
```

Expected: PASS.

- [ ] **Step 5: Manual desktop verification**

Run:

```bash
npm run tauri dev
```

Verify in the App:

- Create three cards.
- Drag the third card out until it becomes a detached card window.
- Drag the detached card back over the console card list.
- Confirm the list shows a dashed placeholder.
- Move the cursor above the first card and below the second card; confirm placeholder index changes.
- Drop the card between the first and second cards.
- Confirm the detached window closes and the card appears between the first and second cards.
- Restart the App and confirm the order remains.
- Click detached-card buttons and confirm they do not start dragging.

- [ ] **Step 6: Commit permission or final fixes**

If Task 5 changed files, commit:

```bash
git add src-tauri/capabilities/default.json src/app/windowBridge.ts
git commit -m "完善卡片拖拽桌面权限"
```

If Task 5 changed no files, skip this commit.

## Task 6: Final Verification And Cleanup

**Files:**
- Review: all files touched by Tasks 1-5

- [ ] **Step 1: Inspect git status**

Run:

```bash
git status --short
```

Expected: only intended changes are present. Existing unrelated untracked files or pre-existing deleted files may remain; do not revert them.

- [ ] **Step 2: Run final verification commands**

Run:

```bash
npm run test
npm run build
cargo check
```

Expected: all PASS.

- [ ] **Step 3: Review behavior against the spec**

Open:

```bash
docs/superpowers/specs/2026-05-16-card-dock-drag-design.md
```

Confirm every acceptance item is implemented:

- Real detached card window still opens.
- Detached card drags back to the console list.
- Dock highlight and placeholder render.
- Drop docks at placeholder index.
- Sort order persists.
- Buttons remain clickable.
- Failed drops do not corrupt card state.

- [ ] **Step 4: Commit final fixes when files changed**

If final verification required small fixes, commit them:

```bash
git add src docs src-tauri
git commit -m "完成卡片拖回插槽交互"
```

If no files changed after the prior commits, do not create an empty commit.
