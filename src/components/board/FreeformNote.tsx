import type { PointerEvent } from 'react';
import type { SceneConnectorSide, SceneNote } from './boardScene';

type FreeformNoteProps = {
  note: SceneNote;
  isArrowToolActive: boolean;
  isSelected: boolean;
  onSelect(noteId: string): void;
  onChange(noteId: string, text: string): void;
  onDragStart(noteId: string, event: PointerEvent<HTMLElement>): void;
  onConnectorPointerDown(noteId: string, side: SceneConnectorSide, event: PointerEvent<HTMLButtonElement>): void;
  onConnectorPointerUp(noteId: string, side: SceneConnectorSide, event: PointerEvent<HTMLButtonElement>): void;
};

export const FreeformNote = ({
  note,
  isArrowToolActive,
  isSelected,
  onSelect,
  onChange,
  onDragStart,
  onConnectorPointerDown,
  onConnectorPointerUp
}: FreeformNoteProps) => (
  <label
    className={`freeform-note ${isSelected ? 'is-selected' : ''}`}
    style={{ left: note.x, top: note.y }}
    onClick={() => onSelect(note.id)}
    onPointerDown={(event) => {
      if (event.target instanceof Element && event.target.closest('button')) return;
      onDragStart(note.id, event);
    }}
  >
    {isArrowToolActive && (
      <>
        <button
          type="button"
          className="note-connector is-left"
          aria-label="便签左连接点"
          onPointerDown={(event) => onConnectorPointerDown(note.id, 'left', event)}
          onPointerUp={(event) => onConnectorPointerUp(note.id, 'left', event)}
        />
        <button
          type="button"
          className="note-connector is-right"
          aria-label="便签右连接点"
          onPointerDown={(event) => onConnectorPointerDown(note.id, 'right', event)}
          onPointerUp={(event) => onConnectorPointerUp(note.id, 'right', event)}
        />
      </>
    )}
    <span>便签内容</span>
    <textarea aria-label="便签内容" value={note.text} onChange={(event) => onChange(note.id, event.target.value)} />
  </label>
);
