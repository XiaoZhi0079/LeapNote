import { useEffect, useRef, useState, type ChangeEvent, type CompositionEvent, type PointerEvent } from 'react';
import type { ColorStatus, StageCardBlock } from '../../domain/types';

const colorLabels: Array<{ colorStatus: ColorStatus; label: string }> = [
  { colorStatus: 'active', label: '进行中' },
  { colorStatus: 'pending', label: '待处理' },
  { colorStatus: 'done', label: '完成' },
  { colorStatus: 'blocked', label: '阻塞' }
];

type StageCardBlockViewProps = {
  stageBlock: StageCardBlock;
  isCurrent: boolean;
  isArrowToolActive: boolean;
  isAnnotationToolActive: boolean;
  isLinked: boolean;
  isSelected: boolean;
  isArrowTarget: boolean;
  arrowRelation: 'free' | 'flow' | 'annotation';
  activeAnchorSide: 'left' | 'right' | 'top' | 'bottom' | null;
  onSelect(stageBlockId: string): void;
  onUpdate(stageBlockId: string, input: { title?: string; note?: string; x?: number; y?: number; colorStatus?: ColorStatus }): void;
  onDragStart(stageBlockId: string, event: PointerEvent<HTMLElement>): void;
  onArrowStart(stageBlockId: string, event: PointerEvent<HTMLElement>): void;
  onMarkCurrent(stageBlockId: string): void;
};

export const StageCardBlockView = ({
  stageBlock,
  isCurrent,
  isArrowToolActive,
  isAnnotationToolActive,
  isLinked,
  isSelected,
  isArrowTarget,
  arrowRelation,
  activeAnchorSide,
  onSelect,
  onUpdate,
  onDragStart,
  onArrowStart,
  onMarkCurrent
}: StageCardBlockViewProps) => {
  const [isStatusPickerOpen, setIsStatusPickerOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState(stageBlock.title);
  const isComposingTitleRef = useRef(false);
  const displayedColorStatus = stageBlock.colorStatus === 'default' ? 'active' : stageBlock.colorStatus;
  const statusLabel = colorLabels.find((option) => option.colorStatus === displayedColorStatus)?.label ?? '进行中';

  useEffect(() => {
    if (!isComposingTitleRef.current) setDraftTitle(stageBlock.title);
  }, [stageBlock.id, stageBlock.title]);

  const commitTitle = (title: string) => {
    onUpdate(stageBlock.id, { title });
  };

  const updateTitleDraft = (event: ChangeEvent<HTMLInputElement>) => {
    const title = event.currentTarget.value;
    setDraftTitle(title);
    const nativeEvent = event.nativeEvent as InputEvent;
    if (isComposingTitleRef.current || nativeEvent.isComposing) return;
    commitTitle(title);
  };

  const finishTitleComposition = (event: CompositionEvent<HTMLInputElement>) => {
    isComposingTitleRef.current = false;
    const title = event.currentTarget.value;
    setDraftTitle(title);
    commitTitle(title);
  };

  return (
    <article
      className={`stage-card-block status-border-${displayedColorStatus} ${isCurrent ? 'is-current' : ''} ${isLinked ? 'is-linked' : ''} ${isSelected ? 'is-selected' : ''} ${isArrowTarget ? 'is-arrow-target' : ''} ${isArrowTarget && arrowRelation === 'flow' ? 'is-arrow-target-flow' : ''} ${isArrowTarget && arrowRelation === 'annotation' ? 'is-arrow-target-annotation' : ''} ${activeAnchorSide ? `is-using-${activeAnchorSide}-anchor` : ''}`}
      style={{ left: stageBlock.x, top: stageBlock.y }}
      onClick={() => onSelect(stageBlock.id)}
      onPointerDown={(event) => {
        if (event.target instanceof Element && event.target.closest('button')) return;
        if (isArrowToolActive) {
          onArrowStart(stageBlock.id, event);
          return;
        }
        onDragStart(stageBlock.id, event);
      }}
    >
      <div className="stage-card-header">
        <div className="stage-status-control" onPointerDown={(event) => event.stopPropagation()}>
          <button
            type="button"
            className={`stage-card-status stage-status-trigger stage-card-status-${displayedColorStatus}`}
            aria-label={`更改阶段状态：${statusLabel}`}
            aria-expanded={isStatusPickerOpen}
            onClick={(event) => {
              event.stopPropagation();
              setIsStatusPickerOpen((isOpen) => !isOpen);
            }}
          >
            {statusLabel}
          </button>
          {isStatusPickerOpen && (
            <div className="stage-status-picker" role="group" aria-label="阶段状态">
              {colorLabels.map((option) => (
                <button
                  type="button"
                  key={option.colorStatus}
                  className={`stage-status-option stage-card-status-${option.colorStatus} ${
                    option.colorStatus === displayedColorStatus ? 'is-selected' : ''
                  }`}
                  aria-pressed={option.colorStatus === displayedColorStatus}
                  onClick={(event) => {
                    event.stopPropagation();
                    onUpdate(stageBlock.id, { colorStatus: option.colorStatus });
                    setIsStatusPickerOpen(false);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </div>
        {isCurrent && <span className="current-badge">当前节点</span>}
      </div>
      <input
        className="stage-card-title-input"
        aria-label="阶段标题"
        placeholder="新阶段"
        value={draftTitle}
        onPointerDown={(event) => {
          if (!isAnnotationToolActive) event.stopPropagation();
        }}
        onFocus={() => onSelect(stageBlock.id)}
        onChange={updateTitleDraft}
        onCompositionStart={() => {
          isComposingTitleRef.current = true;
        }}
        onCompositionEnd={finishTitleComposition}
        onBlur={() => {
          if (!isComposingTitleRef.current) commitTitle(draftTitle);
        }}
      />
      <div className="stage-card-footer">
        <button
          type="button"
          aria-label="标记当前阶段"
          onClick={(event) => {
            event.stopPropagation();
            onMarkCurrent(stageBlock.id);
          }}
        >
          设为当前阶段
        </button>
      </div>
      <span className="arrow-anchor-dot" aria-hidden="true" />
    </article>
  );
};
