import { ArrowLeft, PanelTopOpen, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
import { openBoard, openDetachedCard } from '../../app/windowBridge';
import { searchCards } from '../../domain/mutations';
import { getCurrentStageText } from '../../domain/selectors';
import { WindowShell } from '../shared/WindowShell';

const CARD_DRAG_THRESHOLD = 48;

type CardDragState = {
  cardId: string;
  goal: string;
  currentStage: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  pointerId: number;
  isPastThreshold: boolean;
};

export const ConsoleWindow = () => {
  const {
    state,
    createCardAction,
    updateCardAction,
    detachCardAction,
    trashCardAction,
    restoreCardAction,
    restoreAllTrashedCardsAction,
    permanentlyDeleteTrashedCardAction,
    permanentlyDeleteAllTrashedCardsAction
  } = useNoteHelperStore();
  const [query, setQuery] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [draftGoal, setDraftGoal] = useState('');
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [isTrashView, setIsTrashView] = useState(false);
  const [recalledCardId, setRecalledCardId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<CardDragState | null>(null);
  const dragStateRef = useRef<CardDragState | null>(null);
  const skipNextCardClickRef = useRef(false);
  const editingCard = state.cards.find((card) => card.id === editingCardId);
  const cards = useMemo(
    () => searchCards(state, query).filter((card) => card.placement !== 'detached'),
    [state, query]
  );
  const trashedCards = state.cards.filter((card) => card.sync.deletedAt !== null);

  useEffect(() => {
    const handleRecall = () => {
      const raw = window.localStorage.getItem('notehelper:recalled-card');
      if (!raw) return;
      try {
        const payload = JSON.parse(raw) as { cardId?: string };
        if (!payload.cardId) return;
        setRecalledCardId(payload.cardId);
        window.setTimeout(() => setRecalledCardId(null), 850);
      } catch {
        // Ignore malformed storage from older builds.
      }
    };

    window.addEventListener('storage', handleRecall);
    handleRecall();
    return () => window.removeEventListener('storage', handleRecall);
  }, []);

  const saveDraft = () => {
    const goal = draftGoal.trim();
    if (!goal) return;

    createCardAction(goal, goal);
    setDraftGoal('');
    setIsCreating(false);
  };

  const startEditing = (cardId: string) => {
    const card = state.cards.find((item) => item.id === cardId);
    if (!card) return;
    setEditingCardId(cardId);
    setDraftGoal(card.goal);
    setIsCreating(false);
  };

  const saveEditing = () => {
    if (!editingCardId) return;
    updateCardAction(editingCardId, draftGoal.trim() || '未命名目标', draftGoal.trim());
    setEditingCardId(null);
    setDraftGoal('');
  };

  const cancelDraft = () => {
    setIsCreating(false);
    setEditingCardId(null);
    setDraftGoal('');
  };

  const startCardDrag = (
    cardId: string,
    goal: string,
    currentStage: string,
    event: React.PointerEvent<HTMLElement>
  ) => {
    if (event.button > 0 || (event.target as HTMLElement).closest('.console-card-actions')) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const nextDragState = {
      cardId,
      goal,
      currentStage,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      isPastThreshold: false
    };
    dragStateRef.current = nextDragState;
    setDragState(nextDragState);
  };

  const moveCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const current = dragStateRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
    const nextDragState = {
      ...current,
      x: event.clientX,
      y: event.clientY,
      isPastThreshold: distance > CARD_DRAG_THRESHOLD
    };
    dragStateRef.current = nextDragState;
    setDragState(nextDragState);
  };

  const finishCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const completedDrag = dragStateRef.current;
    if (!completedDrag || completedDrag.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragStateRef.current = null;
    setDragState(null);
    if (completedDrag.isPastThreshold) {
      skipNextCardClickRef.current = true;
      detachCardAction(completedDrag.cardId);
      void openDetachedCard(completedDrag.cardId);
    }
  };

  const cancelCardDrag = (event: React.PointerEvent<HTMLElement>) => {
    const cancelledDrag = dragStateRef.current;
    if (!cancelledDrag || cancelledDrag.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragStateRef.current = null;
    setDragState(null);
  };

  const openCardFromClick = (cardId: string) => {
    if (skipNextCardClickRef.current) {
      skipNextCardClickRef.current = false;
      return;
    }
    detachCardAction(cardId);
    void openDetachedCard(cardId);
  };

  return (
    <WindowShell title="NoteHelper" className="console-window">
      <main className="console-body">
        {isTrashView ? (
          <div className="trash-toolbar" aria-label="回收站导航">
            <button
              className="trash-back-button"
              type="button"
              aria-label="返回卡片列表"
              onClick={() => setIsTrashView(false)}
            >
              <ArrowLeft size={15} />
              <span>返回</span>
            </button>
            <h2>回收站</h2>
          </div>
        ) : (
          <div className="console-toolbar">
            <label className="search-box">
              <Search size={16} />
              <input
                aria-label="搜索卡片"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索卡片..."
              />
            </label>
            <button
              className="console-toolbar-button"
              type="button"
              aria-label="新增卡片"
              onClick={() => {
                setIsCreating(true);
                setEditingCardId(null);
                setDraftGoal('');
              }}
            >
              <Plus size={15} />
            </button>
            <button
              className="console-toolbar-button trash-toggle-button"
              type="button"
              aria-label="打开回收站"
              onClick={() => {
                cancelDraft();
                setIsTrashView(true);
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}

        {isTrashView ? (
          <section className="console-view trash-view" aria-label="回收站列表">
            <div className="inline-trash-list">
              {trashedCards.length === 0 && <p className="trash-empty">回收站为空</p>}
              {trashedCards.length > 0 &&
                trashedCards.map((card) => (
                  <article className="trash-card" key={card.id}>
                    <span>
                      <strong>{card.goal}</strong>
                      <em>删除于 {card.sync.deletedAt?.slice(0, 10)}</em>
                    </span>
                    <div className="trash-card-actions">
                      <button
                        type="button"
                        aria-label="恢复卡片"
                        onClick={() => restoreCardAction(card.id)}
                      >
                        <RotateCcw size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label="彻底删除卡片"
                        onClick={() => permanentlyDeleteTrashedCardAction(card.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </article>
                ))}
            </div>
            <div className="trash-bulk-actions">
              <button type="button" disabled={trashedCards.length === 0} onClick={restoreAllTrashedCardsAction}>
                恢复全部
              </button>
              <button
                type="button"
                disabled={trashedCards.length === 0}
                onClick={permanentlyDeleteAllTrashedCardsAction}
              >
                清空回收站
              </button>
            </div>
          </section>
        ) : (
          <div className="console-view card-list">
            {(isCreating || editingCard) && (
              <form
                className="new-card-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (editingCard) saveEditing();
                  else saveDraft();
                }}
              >
                <label>
                  目标
                  <input
                    aria-label="目标"
                    autoFocus
                    value={draftGoal}
                    onChange={(event) => setDraftGoal(event.target.value)}
                    placeholder="输入目标"
                  />
                </label>
                <div>
                  <button type="submit">保存</button>
                  <button type="button" onClick={cancelDraft}>
                    取消
                  </button>
                </div>
              </form>
            )}
            {cards.map((card, index) => {
              const currentStage = getCurrentStageText(state, card.id);
              return (
                <article
                  className={`console-card ${index === 0 ? 'is-selected' : ''} ${
                    dragState?.cardId === card.id ? 'is-dragging-origin' : ''
                  } ${recalledCardId === card.id ? 'is-recalled' : ''}`}
                  key={card.id}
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
              );
            })}
          </div>
        )}

        {dragState && (
          <div
            className={`drag-card-ghost ${dragState.isPastThreshold ? 'is-detached' : ''}`}
            style={{ left: dragState.x, top: dragState.y }}
          >
            <span className="status-dot status-active" />
            <span>
              <strong>{dragState.goal}</strong>
              <em>当前阶段：{dragState.currentStage}</em>
            </span>
          </div>
        )}
      </main>
    </WindowShell>
  );
};
