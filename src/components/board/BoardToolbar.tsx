import {
  ArrowRight,
  Eraser,
  Expand,
  Minus,
  MousePointer2,
  PenLine,
  Plus,
  SquarePlus,
  StickyNote,
  Trash2,
  Undo2
} from 'lucide-react';
import type { BoardTool, FreeformScene } from './boardScene';

const penColors = [
  { label: '青色', value: '#0f766e' },
  { label: '红色', value: '#ef4444' },
  { label: '蓝色', value: '#2563eb' },
  { label: '黄色', value: '#f59e0b' },
  { label: '黑色', value: '#111827' }
];

type BoardToolbarProps = {
  activeTool: BoardTool;
  sceneHistory: FreeformScene['history'];
  penColor: string;
  penWidth: number;
  zoom: number;
  hasSelection: boolean;
  onToolChange(tool: BoardTool): void;
  onUndo(): void;
  onDeleteSelection(): void;
  onPenColorChange(color: string): void;
  onPenWidthChange(width: number): void;
  onAddNote(): void;
  onAddStage(): void;
  onZoomChange(zoom: number): void;
  onResetView(): void;
};

export const BoardToolbar = ({
  activeTool,
  sceneHistory,
  penColor,
  penWidth,
  zoom,
  hasSelection,
  onToolChange,
  onUndo,
  onDeleteSelection,
  onPenColorChange,
  onPenWidthChange,
  onAddNote,
  onAddStage,
  onZoomChange,
  onResetView
}: BoardToolbarProps) => (
  <div className="board-toolbar freeform-toolbar">
    <button
      className={activeTool === 'select' ? 'is-active' : ''}
      type="button"
      aria-label="选择"
      onClick={() => onToolChange('select')}
    >
      <MousePointer2 size={20} />
    </button>
    <button
      className={activeTool === 'draw' ? 'is-active' : ''}
      type="button"
      aria-label="手绘"
      onClick={() => onToolChange('draw')}
    >
      <PenLine size={18} />
    </button>
    <button
      className={activeTool === 'erase' ? 'is-active' : ''}
      type="button"
      aria-label="橡皮擦"
      onClick={() => onToolChange('erase')}
    >
      <Eraser size={18} />
    </button>
    <button
      className={activeTool === 'arrow' ? 'is-active' : ''}
      type="button"
      aria-label="箭头"
      onClick={() => onToolChange('arrow')}
    >
      <ArrowRight size={18} />
    </button>
    <button type="button" aria-label="撤销" disabled={sceneHistory.length === 0} onClick={onUndo}>
      <Undo2 size={18} />
    </button>
    <button type="button" aria-label="删除选中元素" disabled={!hasSelection} onClick={onDeleteSelection}>
      <Trash2 size={18} />
    </button>
    <label className="pen-control">
      <span>颜色</span>
      <select aria-label="画笔颜色" value={penColor} onChange={(event) => onPenColorChange(event.target.value)}>
        {penColors.map((color) => (
          <option key={color.value} value={color.value}>
            {color.label}
          </option>
        ))}
      </select>
    </label>
    <label className="pen-control pen-width-control">
      <span>粗细</span>
      <input
        aria-label="画笔粗细"
        max="14"
        min="2"
        step="1"
        type="range"
        value={penWidth}
        onChange={(event) => onPenWidthChange(Number(event.target.value))}
      />
      <em>{penWidth}</em>
    </label>
    <button type="button" aria-label="新增便签" onClick={onAddNote}>
      <StickyNote size={18} />
    </button>
    <button type="button" aria-label="新增阶段" onClick={onAddStage}>
      <SquarePlus size={19} />
    </button>
    <div className="board-spacer" />
    <div className="board-zoom-controls">
      <button type="button" aria-label="缩小" onClick={() => onZoomChange(zoom - 0.1)}>
        <Minus size={18} />
      </button>
      <span>{Math.round(zoom * 100)}%</span>
      <button type="button" aria-label="放大" onClick={() => onZoomChange(zoom + 0.1)}>
        <Plus size={18} />
      </button>
      <button type="button" aria-label="重置视图" onClick={onResetView}>
        <Expand size={18} />
      </button>
    </div>
  </div>
);
