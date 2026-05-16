import { ArrowLeft, PanelTopOpen, Pin } from 'lucide-react';
import { useState } from 'react';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
import {
  markCardRecalled,
  openBoard,
  openConsole,
  setAlwaysOnTop,
  startDraggingCurrentWindow
} from '../../app/windowBridge';
import { getCurrentStageText } from '../../domain/selectors';

export const DetachedCardWindow = ({ cardId }: { cardId: string }) => {
  const { state } = useNoteHelperStore();
  const [isPinned, setIsPinned] = useState(false);
  const card = state.cards.find((item) => item.id === cardId);
  if (!card) return <main className="detached-card-stage">未找到卡片</main>;

  const currentStage = getCurrentStageText(state, cardId);

  const togglePin = async () => {
    const nextPinned = !isPinned;
    setIsPinned(nextPinned);
    await setAlwaysOnTop(nextPinned);
  };

  return (
    <main className="detached-card-stage">
      <article
        className="console-card detached-card"
        data-tauri-drag-region
        onMouseDown={(event) => {
          if (event.button !== 0 || (event.target as HTMLElement).closest('.console-card-actions button')) return;
          void startDraggingCurrentWindow();
        }}
      >
        <span className={`status-dot status-${card.colorStatus}`} />
        <button className="console-card-text" type="button">
          <strong>{card.goal}</strong>
          <span>当前阶段：{currentStage}</span>
        </button>
        <div className="console-card-actions">
          <button
            className={isPinned ? 'is-pinned' : ''}
            type="button"
            aria-label="置顶"
            onClick={togglePin}
          >
            <Pin size={16} />
          </button>
          <button aria-label="打开画板" type="button" onClick={() => void openBoard(card.id)}>
            <PanelTopOpen size={16} />
          </button>
          <button
            aria-label="收回"
            type="button"
            onClick={() => {
              markCardRecalled(card.id);
              void openConsole();
            }}
          >
            <ArrowLeft size={16} />
          </button>
        </div>
      </article>
    </main>
  );
};
