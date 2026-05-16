import { render, screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { NoteHelperStoreProvider } from '../../app/NoteHelperStore';
import type { NoteHelperState } from '../../domain/types';
import { DetachedCardWindow } from './DetachedCardWindow';

describe('DetachedCardWindow', () => {
  test('renders a detached console card without a floating-window shell', async () => {
    localStorage.clear();
    const state: NoteHelperState = {
      cards: [
        {
          id: 'card_1',
          title: '内部标题不显示',
          goal: '完成产品公测发布',
          status: 'active',
          colorStatus: 'active',
          sortOrder: 1000,
          currentNodeId: 'node_1',
          createdAt: '2026-05-15T00:00:00.000Z',
          updatedAt: '2026-05-15T00:00:00.000Z',
          sync: {
            deviceId: null,
            revision: 1,
            updatedAt: '2026-05-15T00:00:00.000Z',
            deletedAt: null
          }
        }
      ],
      nodes: [
        {
          id: 'node_1',
          cardId: 'card_1',
          text: '准备发布清单',
          x: 120,
          y: 120,
          colorStatus: 'active',
          createdAt: '2026-05-15T00:00:00.000Z',
          updatedAt: '2026-05-15T00:00:00.000Z',
          sync: {
            deviceId: null,
            revision: 1,
            updatedAt: '2026-05-15T00:00:00.000Z',
            deletedAt: null
          }
        }
      ],
      edges: []
    };
    localStorage.setItem('notehelper.state', JSON.stringify(state));

    render(
      <NoteHelperStoreProvider>
        <DetachedCardWindow cardId="card_1" />
      </NoteHelperStoreProvider>
    );

    expect(await screen.findByText('完成产品公测发布')).toBeInTheDocument();
    expect(screen.getByText('当前阶段：准备发布清单')).toBeInTheDocument();
    expect(screen.queryByText('内部标题不显示')).not.toBeInTheDocument();
    expect(document.querySelector('.window-titlebar')).not.toBeInTheDocument();
    expect(document.querySelector('.current-node-pill')).not.toBeInTheDocument();
    expect(document.querySelector('.card-meta-row')).not.toBeInTheDocument();
    expect(document.querySelector('.detached-card-stage')).toBeInTheDocument();
    expect(document.querySelector('.detached-card-stage .console-card.detached-card')).toBeInTheDocument();

    const detachedActions = document.querySelector('.console-card-actions') as HTMLElement;
    expect(within(detachedActions).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      '置顶',
      '打开画板',
      '收回'
    ]);
    expect(document.querySelector('.pin-button')).not.toBeInTheDocument();
  });
});
