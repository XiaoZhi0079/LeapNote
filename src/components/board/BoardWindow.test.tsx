import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NoteHelperStoreProvider } from '../../app/NoteHelperStore';
import type { NoteHelperState } from '../../domain/types';
import { BoardWindow } from './BoardWindow';

const reactFlowMocks = vi.hoisted(() => ({
  fitView: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  getZoom: vi.fn(() => 1)
}));

vi.mock('@xyflow/react', async () => ({
  Background: () => <div data-testid="flow-background" />,
  Controls: () => <div data-testid="flow-controls" />,
  Handle: ({ className }: any) => <span className={className} data-testid="flow-handle" />,
  MarkerType: { ArrowClosed: 'arrowclosed' },
  MiniMap: () => <div data-testid="flow-minimap" />,
  Position: { Left: 'left', Right: 'right' },
  ReactFlow: ({ children, edges, nodeTypes, nodes, onEdgeClick, onInit, onNodeClick, onNodesChange }: any) => {
    const instance = {
      fitView: reactFlowMocks.fitView,
      getZoom: reactFlowMocks.getZoom,
      zoomIn: reactFlowMocks.zoomIn,
      zoomOut: reactFlowMocks.zoomOut
    };
    return (
      <div data-testid="react-flow">
        <button type="button" onClick={() => onInit?.(instance)}>
          init-flow
        </button>
        {nodes.map((node: any) => {
          const NodeComponent = nodeTypes?.[node.type];
          return (
            <article data-testid={`flow-node-${node.id}`} key={node.id}>
              <button type="button" onClick={(event) => onNodeClick?.(event, node)}>
                select {node.id}
              </button>
              <button
                type="button"
                onClick={() =>
                  onNodesChange?.([
                    {
                      id: node.id,
                      position: { x: 260, y: 310 },
                      type: 'position'
                    }
                  ])
                }
              >
                move {node.id}
              </button>
              {NodeComponent ? <NodeComponent {...node} /> : node.data.text}
            </article>
          );
        })}
        {edges.map((edge: any) => (
          <button data-testid={`flow-edge-${edge.id}`} key={edge.id} type="button" onClick={(event) => onEdgeClick?.(event, edge)}>
            {edge.label}
          </button>
        ))}
        {children}
      </div>
    );
  },
  addEdge: vi.fn((connection, edges) => [...edges, connection]),
  applyEdgeChanges: vi.fn((changes, edges) => edges),
  applyNodeChanges: vi.fn((changes, nodes) => nodes)
}));

const sync = (revision: number) => ({
  deletedAt: null,
  deviceId: null,
  revision,
  updatedAt: '2026-05-15T00:00:00.000Z'
});

const boardStateFixture = (): NoteHelperState => ({
  cards: [
    {
      id: 'card_1',
      title: '产品发布',
      goal: '完成公测发布',
      status: 'active',
      colorStatus: 'active',
      placement: 'detached',
      sortOrder: 1000,
      currentNodeId: 'node_1',
      createdAt: '2026-05-15T00:00:00.000Z',
      updatedAt: '2026-05-15T00:00:00.000Z',
      sync: sync(1)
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
      sync: sync(2)
    },
    {
      id: 'node_2',
      cardId: 'card_1',
      text: '完成灰度验证',
      x: 320,
      y: 160,
      colorStatus: 'pending',
      createdAt: '2026-05-15T00:00:00.000Z',
      updatedAt: '2026-05-15T00:00:00.000Z',
      sync: sync(3)
    }
  ],
  edges: [
    {
      id: 'edge_1',
      cardId: 'card_1',
      sourceNodeId: 'node_1',
      targetNodeId: 'node_2',
      label: '通过后继续',
      colorStatus: 'pending',
      createdAt: '2026-05-15T00:00:00.000Z',
      updatedAt: '2026-05-15T00:00:00.000Z',
      sync: sync(4)
    }
  ]
});

const renderBoard = async () => {
  localStorage.clear();
  localStorage.setItem('notehelper.state', JSON.stringify(boardStateFixture()));
  render(
    <NoteHelperStoreProvider>
      <BoardWindow cardId="card_1" />
    </NoteHelperStoreProvider>
  );
  await waitFor(() => expect(screen.getAllByDisplayValue('准备发布清单').length).toBeGreaterThan(0));
};

describe('BoardWindow', () => {
  beforeEach(() => {
    reactFlowMocks.fitView.mockReset();
    reactFlowMocks.zoomIn.mockReset();
    reactFlowMocks.zoomOut.mockReset();
    reactFlowMocks.getZoom.mockReset();
    reactFlowMocks.getZoom.mockReturnValue(1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('wires toolbar zoom controls to the React Flow instance', async () => {
    await renderBoard();

    fireEvent.click(screen.getByText('init-flow'));
    reactFlowMocks.getZoom.mockReturnValue(1.2);
    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    reactFlowMocks.getZoom.mockReturnValue(0.9);
    fireEvent.click(screen.getByRole('button', { name: '缩小' }));
    fireEvent.click(screen.getByRole('button', { name: '适应画布' }));

    expect(reactFlowMocks.zoomIn).toHaveBeenCalledTimes(1);
    expect(reactFlowMocks.zoomOut).toHaveBeenCalledTimes(1);
    expect(reactFlowMocks.fitView).toHaveBeenCalledTimes(1);
    expect(screen.getByText('90%')).toBeInTheDocument();
  });

  test('keeps node text controls isolated from canvas dragging', async () => {
    await renderBoard();

    const node = screen.getByTestId('flow-node-node_1');
    const input = within(node).getByLabelText('节点文本');
    expect(input).toHaveClass('nodrag');
    expect(input).toHaveClass('nopan');
    fireEvent.change(input, { target: { value: '发布清单已确认' } });

    await waitFor(() => expect(within(node).getByDisplayValue('发布清单已确认')).toBeInTheDocument());
  });

  test('renders visible connection handles for manual line drawing', async () => {
    await renderBoard();

    const node = screen.getByTestId('flow-node-node_1');
    const handles = within(node).getAllByTestId('flow-handle');

    expect(handles).toHaveLength(2);
    expect(handles[0]).toHaveClass('flow-node-handle');
    expect(handles[1]).toHaveClass('flow-node-handle');
  });

  test('edits the selected edge from a focused inspector instead of the always-on edge list', async () => {
    await renderBoard();

    fireEvent.click(screen.getByTestId('flow-edge-edge_1'));
    fireEvent.change(screen.getByLabelText('连线文本'), { target: { value: '验证通过' } });
    fireEvent.change(screen.getByLabelText('连线状态'), { target: { value: 'done' } });

    await waitFor(() => expect(screen.getByTestId('flow-edge-edge_1')).toHaveTextContent('验证通过'));
    expect(screen.queryByText('edge_1')).not.toBeInTheDocument();
  });

  test('deletes the selected edge without deleting connected nodes', async () => {
    await renderBoard();

    fireEvent.click(screen.getByTestId('flow-edge-edge_1'));
    fireEvent.click(screen.getByRole('button', { name: '删除连线' }));

    await waitFor(() => expect(screen.queryByTestId('flow-edge-edge_1')).not.toBeInTheDocument());
    expect(screen.getAllByDisplayValue('准备发布清单').length).toBeGreaterThan(0);
    expect(screen.getAllByDisplayValue('完成灰度验证').length).toBeGreaterThan(0);
  });

  test('persists node position changes from React Flow', async () => {
    await renderBoard();

    fireEvent.click(screen.getByText('move node_1'));

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('notehelper.state') ?? '{}') as NoteHelperState;
      expect(stored.nodes.find((node) => node.id === 'node_1')).toMatchObject({ x: 260, y: 310 });
    });
  });

  test('adds a free node without forcing it into the existing linear flow', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增节点' }));

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('notehelper.state') ?? '{}') as NoteHelperState;
      expect(stored.nodes).toHaveLength(3);
      expect(stored.edges).toHaveLength(1);
    });
  });

  test('creates a branch from the selected node when requested', async () => {
    await renderBoard();

    fireEvent.click(screen.getByText('select node_1'));
    fireEvent.click(screen.getByRole('button', { name: '创建分支' }));

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('notehelper.state') ?? '{}') as NoteHelperState;
      expect(stored.nodes).toHaveLength(3);
      expect(stored.edges).toHaveLength(2);
      expect(stored.edges.find((edge) => edge.id !== 'edge_1')).toMatchObject({
        sourceNodeId: 'node_1',
        label: '分支'
      });
    });
  });

  test('does not render the passive summary panel over the canvas', async () => {
    await renderBoard();

    expect(document.querySelector('.summary-panel')).not.toBeInTheDocument();
    expect(screen.queryByText('流程摘要')).not.toBeInTheDocument();
  });
});
