import type { PointerEvent } from 'react';
import type { ColorStatus, StageCardBlock } from '../../domain/types';
import type { SceneConnectorSide } from './boardScene';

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
  onSelect(stageBlockId: string): void;
  onUpdate(stageBlockId: string, input: { title?: string; note?: string; x?: number; y?: number; colorStatus?: ColorStatus }): void;
  onDragStart(stageBlockId: string, event: PointerEvent<HTMLElement>): void;
  onConnectorPointerDown(stageBlockId: string, side: SceneConnectorSide, event: PointerEvent<HTMLButtonElement>): void;
  onConnectorPointerUp(stageBlockId: string, side: SceneConnectorSide, event: PointerEvent<HTMLButtonElement>): void;
  onMarkCurrent(stageBlockId: string): void;
};

export const StageCardBlockView = ({
  stageBlock,
  isCurrent,
  isArrowToolActive,
  isLinked,
  isSelected,
  onSelect,
  onUpdate,
  onDragStart,
  onConnectorPointerDown,
  onConnectorPointerUp,
  onMarkCurrent
}: StageCardBlockViewProps) => (
  <article
    className={`stage-card-block status-border-${stageBlock.colorStatus} ${isCurrent ? 'is-current' : ''} ${isLinked ? 'is-linked' : ''} ${isSelected ? 'is-selected' : ''}`}
    style={{ left: stageBlock.x, top: stageBlock.y }}
    onClick={() => onSelect(stageBlock.id)}
    onPointerDown={(event) => {
      if (event.target instanceof Element && event.target.closest('button, select')) return;
      onDragStart(stageBlock.id, event);
    }}
  >
    {isCurrent && <span className="current-badge">当前</span>}
    {isArrowToolActive && (
      <>
        <button
          type="button"
          className="stage-card-connector is-left"
          aria-label="阶段左连接点"
          onPointerDown={(event) => onConnectorPointerDown(stageBlock.id, 'left', event)}
          onPointerUp={(event) => onConnectorPointerUp(stageBlock.id, 'left', event)}
        />
        <button
          type="button"
          className="stage-card-connector is-right"
          aria-label="阶段右连接点"
          onPointerDown={(event) => onConnectorPointerDown(stageBlock.id, 'right', event)}
          onPointerUp={(event) => onConnectorPointerUp(stageBlock.id, 'right', event)}
        />
      </>
    )}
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
      placeholder="说明"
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
      <button type="button" aria-label="设为当前阶段" disabled={!stageBlock.title.trim()} onClick={() => onMarkCurrent(stageBlock.id)}>
        设为当前
      </button>
    </div>
  </article>
);
