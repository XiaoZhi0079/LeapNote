import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { WindowShell } from './WindowShell';

const mocks = vi.hoisted(() => ({
  closeCurrentWindow: vi.fn(),
  minimizeCurrentWindow: vi.fn(),
  startDraggingCurrentWindow: vi.fn()
}));

vi.mock('../../app/windowBridge', () => ({
  closeCurrentWindow: mocks.closeCurrentWindow,
  minimizeCurrentWindow: mocks.minimizeCurrentWindow,
  startDraggingCurrentWindow: mocks.startDraggingCurrentWindow
}));

describe('WindowShell', () => {
  test('starts native window dragging from the title bar', () => {
    render(
      <WindowShell title="NoteHelper">
        <main />
      </WindowShell>
    );

    fireEvent.mouseDown(screen.getByRole('banner'));

    expect(mocks.startDraggingCurrentWindow).toHaveBeenCalledTimes(1);
  });

  test('does not render an unused maximize dot', () => {
    render(
      <WindowShell title="NoteHelper">
        <main />
      </WindowShell>
    );

    expect(document.querySelector('.dot-green')).not.toBeInTheDocument();
  });
});
