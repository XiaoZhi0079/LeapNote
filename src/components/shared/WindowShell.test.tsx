import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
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
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockClear());
  });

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

  test('waits for before-close work before closing the native window', async () => {
    let finishBeforeClose: (() => void) | undefined;
    const onBeforeClose = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishBeforeClose = resolve;
        })
    );
    render(
      <WindowShell title="NoteHelper" onBeforeClose={onBeforeClose}>
        <main />
      </WindowShell>
    );

    fireEvent.click(screen.getByLabelText('关闭窗口'));

    expect(onBeforeClose).toHaveBeenCalledTimes(1);
    expect(mocks.closeCurrentWindow).not.toHaveBeenCalled();

    finishBeforeClose?.();

    await waitFor(() => expect(mocks.closeCurrentWindow).toHaveBeenCalledTimes(1));
  });

  test('does not close the native window when before-close work fails', async () => {
    const onBeforeClose = vi.fn(async () => {
      throw new Error('save failed');
    });
    render(
      <WindowShell title="NoteHelper" onBeforeClose={onBeforeClose}>
        <main />
      </WindowShell>
    );

    fireEvent.click(screen.getByLabelText('关闭窗口'));

    await waitFor(() => expect(onBeforeClose).toHaveBeenCalledTimes(1));
    expect(mocks.closeCurrentWindow).not.toHaveBeenCalled();
  });
});
