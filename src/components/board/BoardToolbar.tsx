import {
  ArrowRight,
  Eraser,
  MousePointer2,
  PenLine,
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
  title: string;
  sceneHistory: FreeformScene['history'];
  penColor: string;
  penWidth: number;
  hasSelection: boolean;
  onToolChange(tool: BoardTool): void;
  onUndo(): void;
  onDeleteSelection(): void;
  onPenColorChange(color: string): void;
  onPenWidthChange(width: number): void;
};

export const BoardToolbar = ({
  activeTool,
  title,
  sceneHistory,
  penColor,
  penWidth,
  hasSelection,
  onToolChange,
  onUndo,
  onDeleteSelection,
  onPenColorChange,
  onPenWidthChange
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
      <div className="tool-popover-anchor">
        <button
          className={activeTool === 'draw' ? 'is-active' : ''}
          type="button"
          aria-label="手绘"
          title="手绘"
          onClick={() => onToolChange('draw')}
        >
          <PenLine size={18} />
        </button>
        {activeTool === 'draw' && (
          <div className="pen-popover" aria-label="画笔设置">
            <select
              className="sr-only-pen-select"
              aria-label="画笔颜色"
              value={penColor}
              onChange={(event) => onPenColorChange(event.target.value)}
            >
              {penColors.map((color) => (
                <option key={color.value} value={color.value}>
                  {color.label}
                </option>
              ))}
            </select>
            <div className="pen-color-swatches">
              {penColors.map((color) => (
                <button
                  key={color.value}
                  className={penColor === color.value ? 'is-selected' : ''}
                  type="button"
                  aria-label={`画笔颜色 ${color.label}`}
                  title={color.label}
                  style={{ backgroundColor: color.value }}
                  onClick={() => onPenColorChange(color.value)}
                />
              ))}
            </div>
            <label className="pen-width-control">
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
          </div>
        )}
      </div>
      <button
        className={activeTool === 'erase' ? 'is-active' : ''}
        type="button"
        aria-label="橡皮擦"
        title="橡皮擦"
        onClick={() => onToolChange('erase')}
      >
        <Eraser size={18} />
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
