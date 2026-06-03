import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type PointerEvent
} from 'react';
import { AlignLeft, Bold, ChevronDown, List, ListOrdered, Palette, Type } from 'lucide-react';
import type { SceneNote, SceneNoteTextFormat } from './boardScene';

const noteTextColors = [
  { label: '墨色', value: '#38444a' },
  { label: '红色', value: '#b94a48' },
  { label: '绿色', value: '#4f7661' },
  { label: '蓝色', value: '#3f6f88' },
  { label: '琥珀', value: '#9a6b22' },
  { label: '灰色', value: '#687780' }
];

const noteFonts = [
  { label: '默认字体', value: 'inherit' },
  { label: '手写风格', value: '"Comic Sans MS", "Segoe Print", cursive' },
  { label: '清爽黑体', value: '"Microsoft YaHei", "PingFang SC", sans-serif' },
  { label: '等宽字体', value: '"Cascadia Code", "Consolas", monospace' }
];

const noteFontSizes = [12, 14, 16, 18, 20];

type NoteSelection = {
  start: number;
  end: number;
};

type NoteToolbarMenu = 'font' | 'size' | 'color' | null;
type NoteStylePanel = {
  x: number;
  y: number;
  selection: NoteSelection;
  activeMenu: NoteToolbarMenu;
};

type FreeformNoteProps = {
  note: SceneNote;
  isArrowToolActive: boolean;
  isSelected: boolean;
  isArrowTarget: boolean;
  arrowRelation: 'free' | 'flow' | 'annotation';
  activeAnchorSide: 'left' | 'right' | 'top' | 'bottom' | null;
  onSelect(noteId: string): void;
  onChange(noteId: string, text: string): void;
  onFormat(noteId: string, selection: NoteSelection, format: Partial<Omit<SceneNoteTextFormat, 'start' | 'end'>>): void;
  onDragStart(noteId: string, event: PointerEvent<HTMLElement>): void;
  onArrowStart(noteId: string, event: PointerEvent<HTMLElement>): void;
};

const getSelectedTextRange = (root: HTMLElement): NoteSelection | null => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const beforeRange = document.createRange();
  beforeRange.selectNodeContents(root);
  beforeRange.setEnd(range.startContainer, range.startOffset);
  const start = beforeRange.toString().length;
  const end = start + range.toString().length;
  if (end <= start) return null;
  return { start, end };
};

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const escapeHtmlAttribute = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const styleAttributeFromFormat = (format?: SceneNoteTextFormat) => {
  const styles = [
    format?.fontFamily ? `font-family: ${format.fontFamily}` : '',
    format?.color ? `color: ${format.color}` : '',
    format?.fontSize ? `font-size: ${format.fontSize}px` : '',
    format?.bold ? 'font-weight: 800' : ''
  ].filter(Boolean);
  return styles.length > 0 ? ` style="${escapeHtmlAttribute(styles.join('; '))}"` : '';
};

const splitTextByFormats = (text: string, formats: SceneNoteTextFormat[] = []) => {
  const normalizedFormats = [...formats]
    .filter((format) => format.end > format.start)
    .sort((first, second) => first.start - second.start);
  const segments: Array<{ text: string; format?: SceneNoteTextFormat; key: string }> = [];
  let cursor = 0;

  normalizedFormats.forEach((format, index) => {
    const start = Math.max(cursor, Math.min(text.length, format.start));
    const end = Math.max(start, Math.min(text.length, format.end));
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), key: `plain-${cursor}-${start}` });
    }
    if (end > start) {
      segments.push({ text: text.slice(start, end), format, key: `format-${index}-${start}-${end}` });
    }
    cursor = end;
  });

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), key: `plain-${cursor}-${text.length}` });
  }
  return segments;
};

const renderNoteHtml = (note: SceneNote) =>
  splitTextByFormats(note.text, note.formats)
    .map((segment) => {
      const className = segment.format ? ' class="note-text-segment"' : '';
      return `<span${className}${styleAttributeFromFormat(segment.format)}>${escapeHtml(segment.text)}</span>`;
    })
    .join('');

const noteFormatKey = (formats: SceneNoteTextFormat[] | undefined) => JSON.stringify(formats ?? []);

export const FreeformNote = ({
  note,
  isArrowToolActive,
  isSelected,
  isArrowTarget,
  arrowRelation,
  activeAnchorSide,
  onSelect,
  onChange,
  onFormat,
  onDragStart,
  onArrowStart
}: FreeformNoteProps) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const renderedFormatKeyRef = useRef<string | null>(null);
  const isComposingRef = useRef(false);
  const lastCommittedTextRef = useRef(note.text);
  const [stylePanel, setStylePanel] = useState<NoteStylePanel | null>(null);

  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (isComposingRef.current) return;
    const nextFormatKey = noteFormatKey(note.formats);
    const textMatches = (editor.textContent ?? '') === note.text;
    const formatChanged = renderedFormatKeyRef.current !== nextFormatKey;
    if (!textMatches || formatChanged) {
      editor.innerHTML = renderNoteHtml(note);
      renderedFormatKeyRef.current = nextFormatKey;
    }
    lastCommittedTextRef.current = note.text;
  }, [note.id, note.text, note.formats]);

  useEffect(() => {
    if (!stylePanel) return undefined;
    const closeFromOutsidePointer = (event: globalThis.PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (toolbarRef.current?.contains(event.target)) return;
      setStylePanel(null);
    };
    const closeFromEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setStylePanel(null);
    };
    document.addEventListener('pointerdown', closeFromOutsidePointer, true);
    document.addEventListener('keydown', closeFromEscape);
    return () => {
      document.removeEventListener('pointerdown', closeFromOutsidePointer, true);
      document.removeEventListener('keydown', closeFromEscape);
    };
  }, [stylePanel]);

  const applyFormat = (format: Partial<Omit<SceneNoteTextFormat, 'start' | 'end'>>) => {
    if (!stylePanel) return;
    onFormat(note.id, stylePanel.selection, format);
    setStylePanel((panel) => (panel ? { ...panel, activeMenu: null } : panel));
  };

  const toggleMenu = (menu: Exclude<NoteToolbarMenu, null>) => {
    setStylePanel((panel) => (panel ? { ...panel, activeMenu: panel.activeMenu === menu ? null : menu } : panel));
  };

  const closeDropdown = () => {
    setStylePanel((panel) => (panel ? { ...panel, activeMenu: null } : panel));
  };

  const commitText = (text: string) => {
    if (lastCommittedTextRef.current === text) return;
    lastCommittedTextRef.current = text;
    onChange(note.id, text);
  };

  const getToolbarPosition = (event: MouseEvent<HTMLDivElement>) => {
    const noteRect = event.currentTarget.closest('.freeform-note')?.getBoundingClientRect();
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const selectionRect =
      range && 'getBoundingClientRect' in range && typeof range.getBoundingClientRect === 'function'
        ? range.getBoundingClientRect()
        : null;
    if (!noteRect) {
      return { x: 0, y: 0 };
    }
    if (selectionRect && (selectionRect.width > 0 || selectionRect.height > 0)) {
      return {
        x: selectionRect.left - noteRect.left + selectionRect.width / 2,
        y: selectionRect.top - noteRect.top - 8
      };
    }
    return {
      x: event.clientX - noteRect.left,
      y: event.clientY - noteRect.top - 8
    };
  };

  return (
    <div
      className={`freeform-note ${isSelected ? 'is-selected' : ''} ${isArrowTarget ? 'is-arrow-target' : ''} ${isArrowTarget && arrowRelation === 'flow' ? 'is-arrow-target-flow' : ''} ${isArrowTarget && arrowRelation === 'annotation' ? 'is-arrow-target-annotation' : ''} ${activeAnchorSide ? `is-using-${activeAnchorSide}-anchor` : ''}`}
      style={{ left: note.x, top: note.y }}
      onClick={() => onSelect(note.id)}
      onPointerDown={(event) => {
        if (event.target instanceof Element && event.target.closest('button, [contenteditable="true"], .note-format-toolbar')) return;
        if (isArrowToolActive) {
          onArrowStart(note.id, event);
          return;
        }
        onDragStart(note.id, event);
      }}
    >
      <span>便签内容</span>
      <div
        ref={editorRef}
        className="note-text-editor"
        aria-label="便签内容"
        contentEditable
        role="textbox"
        suppressContentEditableWarning
        onClick={(event) => {
          event.stopPropagation();
          onSelect(note.id);
        }}
        onInput={(event: FormEvent<HTMLDivElement>) => {
          setStylePanel(null);
          const nativeEvent = event.nativeEvent as InputEvent;
          if (isComposingRef.current || nativeEvent.isComposing) return;
          commitText(event.currentTarget.textContent ?? '');
        }}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={(event) => {
          isComposingRef.current = false;
          setStylePanel(null);
          commitText(event.currentTarget.textContent ?? '');
        }}
        onContextMenu={(event) => {
          const selection = editorRef.current ? getSelectedTextRange(editorRef.current) : null;
          if (!selection) return;
          event.preventDefault();
          event.stopPropagation();
          onSelect(note.id);
          const position = getToolbarPosition(event);
          setStylePanel({
            ...position,
            selection,
            activeMenu: null
          });
        }}
      />
      {stylePanel && (
        <div
          ref={toolbarRef}
          className="note-format-toolbar"
          role="toolbar"
          aria-label="便签文字格式工具栏"
          style={{ left: stylePanel.x, top: stylePanel.y }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="note-format-toolbar-row">
            <button
              type="button"
              className="note-format-dropdown-trigger"
              aria-label="字体"
              aria-expanded={stylePanel.activeMenu === 'font'}
              onClick={() => toggleMenu('font')}
            >
              <Type size={14} />
              <span>字体</span>
              <ChevronDown size={12} />
            </button>
            <button
              type="button"
              className="note-format-dropdown-trigger"
              aria-label="字号"
              aria-expanded={stylePanel.activeMenu === 'size'}
              onClick={() => toggleMenu('size')}
            >
              <span>字号</span>
              <ChevronDown size={12} />
            </button>
            <span className="note-format-separator" aria-hidden="true" />
            <button
              type="button"
              className="note-format-icon-button"
              aria-label="加粗"
              onClick={() => applyFormat({ bold: true })}
            >
              <Bold size={14} />
            </button>
            <button type="button" className="note-format-icon-button" aria-label="左对齐" onClick={closeDropdown}>
              <AlignLeft size={14} />
            </button>
            <button type="button" className="note-format-icon-button" aria-label="编号列表" onClick={closeDropdown}>
              <ListOrdered size={14} />
            </button>
            <button type="button" className="note-format-icon-button" aria-label="项目列表" onClick={closeDropdown}>
              <List size={14} />
            </button>
            <span className="note-format-separator" aria-hidden="true" />
            <button
              type="button"
              className="note-format-icon-button"
              aria-label="文字颜色"
              aria-expanded={stylePanel.activeMenu === 'color'}
              onClick={() => toggleMenu('color')}
            >
              <Palette size={14} />
            </button>
          </div>
          {stylePanel.activeMenu === 'font' && (
            <div className="note-format-menu note-format-font-menu" role="menu" aria-label="字体列表">
              {noteFonts.map((font) => (
                <button
                  type="button"
                  role="menuitem"
                  key={font.label}
                  style={{ fontFamily: font.value }}
                  onClick={() => applyFormat({ fontFamily: font.value })}
                >
                  {font.label}
                </button>
              ))}
            </div>
          )}
          {stylePanel.activeMenu === 'size' && (
            <div className="note-format-menu note-format-size-menu" role="menu" aria-label="字号列表">
              {noteFontSizes.map((fontSize) => (
                <button type="button" role="menuitem" key={fontSize} onClick={() => applyFormat({ fontSize })}>
                  {fontSize}
                </button>
              ))}
            </div>
          )}
          {stylePanel.activeMenu === 'color' && (
            <div className="note-format-menu note-format-color-menu" role="menu" aria-label="文字颜色面板">
              <div className="note-format-swatches">
                {noteTextColors.map((color) => (
                  <button
                    type="button"
                    role="menuitem"
                    key={color.value}
                    aria-label={color.label}
                    title={color.label}
                    style={{ backgroundColor: color.value }}
                    onClick={() => applyFormat({ color: color.value })}
                  />
                ))}
              </div>
              <label className="note-format-more-color">
                <span>更多</span>
                <input
                  type="color"
                  aria-label="更多颜色"
                  defaultValue="#38444a"
                  onChange={(event) => applyFormat({ color: event.currentTarget.value })}
                />
              </label>
            </div>
          )}
        </div>
      )}
      <span className="arrow-anchor-dot" aria-hidden="true" />
    </div>
  );
};
