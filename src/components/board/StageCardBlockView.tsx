import type { PointerEvent } from 'react';
import type { ColorStatus, StageCardBlock } from '../../domain/types';

const colorLabels: Array<{ colorStatus: ColorStatus; label: string }> = [
  { colorStatus: 'default', label: '默认' },
  { colorStatus: 'active', label: '进行中' },
  { colorStatus: 'pending', label: '待处理' },
  { colorStatus: 'done', label: '完成' },
  { colorStatus: 'blocked', label: '阻塞' }
];

type StageCardBlockViewProps = {
  stageBlock: StageCardBlock;
  isCurrent: boolean;
  isArrowToolActive: boolean;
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
  const statusLabel = colorLabels.find((option) => option.colorStatus === stageBlock.colorStatus)?.label ?? '默认';

  return (
    <article
      className={`stage-card-block status-border-${stageBlock.colorStatus} ${isCurrent ? 'is-current' : ''} ${isLinked ? 'is-linked' : ''} ${isSelected ? 'is-selected' : ''} ${isArrowTarget ? 'is-arrow-target' : ''} ${isArrowTarget && arrowRelation === 'flow' ? 'is-arrow-target-flow' : ''} ${isArrowTarget && arrowRelation === 'annotation' ? 'is-arrow-target-annotation' : ''} ${activeAnchorSide ? `is-using-${activeAnchorSide}-anchor` : ''}`}
      style={{ left: stageBlock.x, top: stageBlock.y }}
      onClick={() => onSelect(stageBlock.id)}
      onPointerDown={(event) => {
        if (event.target instanceof Element && event.target.closest('button, select')) return;
        if (isArrowToolActive) {
          onArrowStart(stageBlock.id, event);
          return;
        }
        onDragStart(stageBlock.id, event);
      }}
    >
      <div className="stage-card-header">
        <span className={`stage-card-status stage-card-status-${stageBlock.colorStatus}`}>{statusLabel}</span>
        {isCurrent && <span className="current-badge">当前节点</span>}
      </div>
      <label>
        <span>阶段标题</span>
        <input
          aria-label="阶段标题"
          value={stageBlock.title}
          onChange={(event) => onUpdate(stageBlock.id, { title: event.target.value })}
        />
      </label>
      <textarea
        aria-label="阶段说明"
        placeholder="补充说明"
        value={stageBlock.note}
        onChange={(event) => onUpdate(stageBlock.id, { note: event.target.value })}
      />
      <div className="stage-card-footer">
        <select
          aria-label="阶段状态"
          value={stageBlock.colorStatus}
          onChange={(event) => onUpdate(stageBlock.id, { colorStatus: event.target.value as ColorStatus })}
        >
          {colorLabels.map((option) => (
            <option key={option.colorStatus} value={option.colorStatus}>
              {option.label}
            </option>
          ))}
        </select>
        <button type="button" aria-label="标记当前阶段" disabled={!stageBlock.title.trim()} onClick={() => onMarkCurrent(stageBlock.id)}>
          标记当前
        </button>
      </div>
      <span className="arrow-anchor-dot" aria-hidden="true" />
    </article>
  );
};
