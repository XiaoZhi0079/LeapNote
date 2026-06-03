import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { FreeformNote } from './FreeformNote';

describe('FreeformNote', () => {
  test('keeps IME draft text local until composition ends', () => {
    const onChange = vi.fn();

    render(
      <FreeformNote
        note={{ id: 'note_1', text: '', x: 260, y: 220 }}
        isArrowToolActive={false}
        isSelected={false}
        isArrowTarget={false}
        arrowRelation="free"
        activeAnchorSide={null}
        onSelect={vi.fn()}
        onChange={onChange}
        onFormat={vi.fn()}
        onDragStart={vi.fn()}
        onArrowStart={vi.fn()}
      />
    );

    const editor = screen.getByLabelText('便签内容');

    fireEvent.compositionStart(editor);
    editor.textContent = 'ni';
    fireEvent.input(editor, { currentTarget: editor });

    expect(editor).toHaveTextContent('ni');
    expect(onChange).not.toHaveBeenCalled();

    editor.textContent = '你';
    fireEvent.compositionEnd(editor, { data: '你' });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('note_1', '你');
  });
});
