import type { PointerEvent } from 'react';
import type { SceneNote } from './boardScene';

type FreeformNoteProps = {
  note: SceneNote;
  isArrowToolActive: boolean;
  isSelected: boolean;
  isArrowTarget: boolean;
  onSelect(noteId: string): void;
  onChange(noteId: string, text: string): void;
  onDragStart(noteId: string, event: PointerEvent<HTMLElement>): void;
  onArrowStart(noteId: string, event: PointerEvent<HTMLElement>): void;
};

export const FreeformNote = ({
  note,
  isArrowToolActive,
  isSelected,
  isArrowTarget,
  onSelect,
  onChange,
  onDragStart,
  onArrowStart
}: FreeformNoteProps) => (
  <label
    className={`freeform-note ${isSelected ? 'is-selected' : ''} ${isArrowTarget ? 'is-arrow-target' : ''}`}
    style={{ left: note.x, top: note.y }}
    onClick={() => onSelect(note.id)}
    onPointerDown={(event) => {
      if (event.target instanceof Element && event.target.closest('button')) return;
      if (isArrowToolActive) {
        onArrowStart(note.id, event);
        return;
      }
      onDragStart(note.id, event);
    }}
  >
    <span>便签内容</span>
    <textarea aria-label="便签内容" value={note.text} onChange={(event) => onChange(note.id, event.target.value)} />
  </label>
);
