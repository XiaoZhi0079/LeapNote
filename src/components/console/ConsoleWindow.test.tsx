import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { NoteHelperStoreProvider } from '../../app/NoteHelperStore';
import { ConsoleWindow } from './ConsoleWindow';

describe('ConsoleWindow', () => {
  test('new card flow only asks for a goal instead of a card title', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));

    expect(screen.queryByLabelText('卡片标题')).not.toBeInTheDocument();
    expect(screen.getByLabelText('目标')).toHaveValue('');
    expect(screen.queryByText('产品上线准备')).not.toBeInTheDocument();
  });

  test('saves user-entered card content', async () => {
    localStorage.clear();
    vi.spyOn(window, 'open').mockReturnValue(null);
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '从空白开始');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(screen.getByText('从空白开始')).toBeInTheDocument();
    expect(screen.getByText('当前阶段：还没有当前阶段')).toBeInTheDocument();
  });

  test('drags a compact console card out of the slot area as the same card', async () => {
    localStorage.clear();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '脱离插槽卡片');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /脱离插槽卡片/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(dragTarget, { pointerId: 1, clientX: 78, clientY: 22 });
    expect(document.querySelector('.drag-card-ghost')).toHaveTextContent('脱离插槽卡片');
    expect(document.querySelector('.drag-card-ghost')).toHaveTextContent('当前阶段：还没有当前阶段');
    fireEvent.pointerUp(dragTarget, { pointerId: 1, clientX: 78, clientY: 22 });

    expect(open).toHaveBeenCalledWith(
      expect.stringContaining('?window=detached-card&cardId='),
      expect.stringContaining('detached-card-'),
      'width=292,height=54'
    );
    expect(screen.queryByRole('button', { name: /脱离插槽卡片/ })).not.toBeInTheDocument();
  });

  test('keeps short pointer movement as a normal card click', async () => {
    localStorage.clear();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '仍然按点击处理');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /仍然按点击处理/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 2, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(dragTarget, { pointerId: 2, clientX: 42, clientY: 25 });
    fireEvent.pointerUp(dragTarget, { pointerId: 2, clientX: 42, clientY: 25 });

    expect(open).not.toHaveBeenCalled();

    await userEvent.click(card);

    expect(open).toHaveBeenCalledTimes(1);
  });

  test('does not open a floating card when pointer dragging is cancelled', async () => {
    localStorage.clear();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '不打开窗口');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    const card = screen.getByRole('button', { name: /不打开窗口/ });
    const dragTarget = card.closest('article') as HTMLElement;
    fireEvent.pointerDown(dragTarget, { button: 0, pointerId: 3, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(dragTarget, { pointerId: 3, clientX: 90, clientY: 20 });
    fireEvent.pointerCancel(dragTarget, { pointerId: 3, clientX: 90, clientY: 20 });

    expect(open).not.toHaveBeenCalled();
  });

  test('switches to an inline trash view from the toolbar instead of opening a dialog', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '从搜索栏进入回收站');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    await userEvent.click(screen.getByRole('button', { name: '删除卡片' }));

    expect(screen.queryByText('查看')).not.toBeInTheDocument();
    expect(screen.queryByText(/^回收站 1$/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '打开回收站' }));

    expect(screen.queryByRole('dialog', { name: '回收站' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '返回卡片列表' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '回收站' })).toBeInTheDocument();
    expect(screen.getByText('从搜索栏进入回收站')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '恢复卡片' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '彻底删除卡片' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '恢复全部' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清空回收站' })).toBeInTheDocument();
  });

  test('places create and trash actions beside the search box without a bottom create area', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    expect(await screen.findByLabelText('搜索卡片')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新增卡片' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开回收站' })).toBeInTheDocument();
    expect(document.querySelector('.create-card-button')).not.toBeInTheDocument();
  });

  test('does not mark the trash button when trash contains cards', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '回收站有内容也保持普通按钮');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    await userEvent.click(screen.getByRole('button', { name: '删除卡片' }));

    expect(screen.getByRole('button', { name: '打开回收站' })).not.toHaveClass('has-trash');
  });

  test('restores all cards and permanently deletes one card from the inline trash view', async () => {
    localStorage.clear();
    render(
      <NoteHelperStoreProvider>
        <ConsoleWindow />
      </NoteHelperStoreProvider>
    );

    await userEvent.click(screen.getByRole('button', { name: '新增卡片' }));
    await userEvent.type(screen.getByLabelText('目标'), '批量恢复');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    await userEvent.click(screen.getByRole('button', { name: '删除卡片' }));
    await userEvent.click(screen.getByRole('button', { name: '打开回收站' }));
    await userEvent.click(screen.getByRole('button', { name: '恢复全部' }));

    expect(screen.getByText('回收站为空')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '返回卡片列表' }));
    expect(screen.getByText('批量恢复')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '删除卡片' }));
    await userEvent.click(screen.getByRole('button', { name: '打开回收站' }));
    await userEvent.click(screen.getByRole('button', { name: '彻底删除卡片' }));

    expect(screen.getByText('回收站为空')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '返回卡片列表' }));
    expect(screen.queryByText('批量恢复')).not.toBeInTheDocument();
  });
});
