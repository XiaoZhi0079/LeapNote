import {
  ArrowRight,
  MousePointer2,
  SquarePlus,
  StickyNote,
  Trash2,
  Undo2
} from 'lucide-react';
import type { BoardTool, FreeformScene } from './boardScene';

type BoardToolbarProps = {
  activeTool: BoardTool;
  title: string;
  sceneHistory: FreeformScene['history'];
  hasSelection: boolean;
  onToolChange(tool: BoardTool): void;
  onAddNote(): void;
  onAddStage(): void;
  onUndo(): void;
  onDeleteSelection(): void;
};

export const BoardToolbar = ({
  activeTool,
  title,
  sceneHistory,
  hasSelection,
  onToolChange,
  onAddNote,
  onAddStage,
  onUndo,
  onDeleteSelection
}: BoardToolbarProps) => (
  <div className="board-toolbar freeform-toolbar">
    <div className="toolbar-group primary-tools">
      <button
        className={activeTool === 'select' ? 'is-active' : ''}
        type="button"
        aria-label="选择"
        title="选择"
        onClick={() => onToolChange('select')}
      >
        <MousePointer2 size={19} />
      </button>
      <button
        type="button"
        aria-label="新增阶段"
        title="新增阶段"
        onClick={onAddStage}
      >
        <SquarePlus size={18} />
      </button>
      <button
        type="button"
        aria-label="新增便签"
        title="新增便签"
        onClick={onAddNote}
      >
        <StickyNote size={18} />
      </button>
      <button
        className={activeTool === 'arrow' ? 'is-active' : ''}
        type="button"
        aria-label="箭头"
        title="箭头"
        onClick={() => onToolChange('arrow')}
      >
        <ArrowRight size={18} />
      </button>
    </div>
    <div className="board-toolbar-title">{title}</div>
    <div className="toolbar-group history-tools">
      <button type="button" aria-label="撤销" title="撤销" disabled={sceneHistory.length === 0} onClick={onUndo}>
        <Undo2 size={18} />
      </button>
      <button type="button" aria-label="删除选中元素" title="删除选中元素" disabled={!hasSelection} onClick={onDeleteSelection}>
        <Trash2 size={18} />
      </button>
    </div>
  </div>
);
