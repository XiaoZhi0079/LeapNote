import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeProps
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Expand, Minus, MousePointer2, Plus, Sparkles, SquarePlus, Trash2, Upload } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
import { summarizeFlow } from '../../domain/flowSummary';
import { getEdgesForCard, getNodesForCard } from '../../domain/selectors';
import { WindowShell } from '../shared/WindowShell';
import type { ColorStatus } from '../../domain/types';

type FlowNodeData = {
  text: string;
  colorStatus: string;
  isCurrent: boolean;
  onSetCurrent(): void;
  onRename(text: string): void;
};

const FlowCardNode = memo(({ data }: NodeProps<Node<FlowNodeData>>) => (
  <div className={`flow-card-node status-border-${data.colorStatus} ${data.isCurrent ? 'is-current' : ''}`}>
    <Handle type="target" position={Position.Left} />
    {data.isCurrent && <span className="current-badge">当前</span>}
    <input
      aria-label="节点文本"
      value={data.text}
      onChange={(event) => data.onRename(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
    />
    <button type="button" onClick={data.onSetCurrent}>
      设为当前
    </button>
    <Handle type="source" position={Position.Right} />
  </div>
));

FlowCardNode.displayName = 'FlowCardNode';

const nodeTypes = {
  cardNode: FlowCardNode
};

export const BoardWindow = ({ cardId }: { cardId: string }) => {
  const {
    state,
    createNodeAction,
    updateNodeAction,
    deleteNodeAction,
    createEdgeAction,
    updateEdgeAction,
    deleteEdgeAction,
    markCurrentNodeAction
  } = useNoteHelperStore();
  const card = state.cards.find((item) => item.id === cardId);
  const nodes = getNodesForCard(state, cardId);
  const edges = getEdgesForCard(state, cardId);
  const summary = useMemo(() => summarizeFlow(state, cardId), [state, cardId]);
  const [draftEdgeLabel, setDraftEdgeLabel] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  if (!card) return <WindowShell title="画板">未找到卡片</WindowShell>;

  const addNode = () => {
    const nodeId = createNodeAction(cardId, '', 160 + nodes.length * 160, 160 + (nodes.length % 3) * 90);
    if (nodes.length > 0) createEdgeAction(cardId, nodes[nodes.length - 1].id, nodeId, '下一步');
    markCurrentNodeAction(cardId, nodeId);
  };

  const flowNodes: Node<FlowNodeData>[] = nodes.map((node) => ({
    id: node.id,
    type: 'cardNode',
    position: { x: node.x, y: node.y },
    data: {
      text: node.text,
      colorStatus: node.colorStatus,
      isCurrent: card.currentNodeId === node.id,
      onSetCurrent: () => markCurrentNodeAction(cardId, node.id),
      onRename: (text) => updateNodeAction(node.id, text, node.x, node.y)
    }
  }));
  const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? nodes.find((node) => node.id === card.currentNodeId);

  const flowEdges: Edge[] = edges.map((edge) => ({
    id: edge.id,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    label: edge.label,
    markerEnd: { type: MarkerType.ArrowClosed },
    style: {
      stroke:
        edge.colorStatus === 'blocked'
          ? '#ef4444'
          : edge.colorStatus === 'done'
            ? '#10b981'
            : edge.colorStatus === 'pending'
              ? '#f59e0b'
              : '#55c8be',
      strokeWidth: 2.5
    }
  }));

  const handleNodeChanges = (changes: NodeChange[]) => {
    applyNodeChanges(changes, flowNodes);
    for (const change of changes) {
      if (change.type === 'position' && change.position) {
        const node = nodes.find((item) => item.id === change.id);
        if (node) updateNodeAction(node.id, node.text, change.position.x, change.position.y);
      }
    }
  };

  const handleEdgeChanges = (changes: EdgeChange[]) => {
    applyEdgeChanges(changes, flowEdges);
  };

  const handleConnect = (connection: Connection) => {
    if (!connection.source || !connection.target) return;
    addEdge(connection, flowEdges);
    createEdgeAction(cardId, connection.source, connection.target, draftEdgeLabel.trim() || '下一步');
    setDraftEdgeLabel('');
  };

  return (
    <WindowShell title={`画板 — ${card.title}`} className="board-window">
      <main className="board-body">
        <div className="board-toolbar">
          <button className="is-active" type="button" aria-label="选择">
            <MousePointer2 size={20} />
          </button>
          <button type="button" aria-label="新增节点" onClick={addNode}>
            <SquarePlus size={19} />
          </button>
          <button type="button" aria-label="导出">
            <Upload size={19} />
          </button>
          <button type="button" aria-label="摘要">
            <Sparkles size={19} />
          </button>
          <div className="board-spacer" />
          <div className="board-zoom-controls">
            <button type="button" aria-label="缩小">
              <Minus size={18} />
            </button>
            <span>100%</span>
            <button type="button" aria-label="放大">
              <Plus size={18} />
            </button>
            <button type="button" aria-label="适应画布">
              <Expand size={18} />
            </button>
          </div>
        </div>
        <section className="canvas">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            onNodesChange={handleNodeChanges}
            onEdgesChange={handleEdgeChanges}
            onConnect={handleConnect}
            onNodeClick={(_, node) => setSelectedNodeId(node.id)}
            fitView
          >
            <Background color="#9bb7b5" gap={36} size={1.3} />
            <MiniMap pannable zoomable />
            <Controls />
          </ReactFlow>
          {edges.length > 0 && (
            <div className="edge-editor">
              <span>连线</span>
              {edges.map((edge) => (
                <label key={edge.id}>
                  {edge.sourceNodeId.slice(0, 6)} → {edge.targetNodeId.slice(0, 6)}
                  <span>
                    <input value={edge.label} onChange={(event) => updateEdgeAction(edge.id, event.target.value)} />
                    <select
                      aria-label="连线状态"
                      value={edge.colorStatus}
                      onChange={(event) => updateEdgeAction(edge.id, edge.label, event.target.value as ColorStatus)}
                    >
                      <option value="default">默认</option>
                      <option value="pending">待处理</option>
                      <option value="active">进行中</option>
                      <option value="done">完成</option>
                      <option value="blocked">阻塞</option>
                    </select>
                    <button type="button" aria-label="删除连线" onClick={() => deleteEdgeAction(edge.id)}>
                      <Trash2 size={14} />
                    </button>
                  </span>
                </label>
              ))}
            </div>
          )}
          {selectedNode && (
            <aside className="node-inspector">
              <strong>节点属性</strong>
              <label>
                文本
                <input
                  value={selectedNode.text}
                  onChange={(event) =>
                    updateNodeAction(selectedNode.id, event.target.value, selectedNode.x, selectedNode.y)
                  }
                />
              </label>
              <label>
                状态
                <select
                  value={selectedNode.colorStatus}
                  onChange={(event) =>
                    updateNodeAction(
                      selectedNode.id,
                      selectedNode.text,
                      selectedNode.x,
                      selectedNode.y,
                      event.target.value as ColorStatus
                    )
                  }
                >
                  <option value="default">默认</option>
                  <option value="pending">待处理</option>
                  <option value="active">进行中</option>
                  <option value="done">完成</option>
                  <option value="blocked">阻塞</option>
                </select>
              </label>
              <div>
                <button type="button" onClick={() => markCurrentNodeAction(cardId, selectedNode.id)}>
                  设为当前
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteNodeAction(selectedNode.id);
                    setSelectedNodeId(null);
                  }}
                >
                  <Trash2 size={14} />
                  删除
                </button>
              </div>
            </aside>
          )}
          <aside className="summary-panel">
            <strong>
              <span>AI</span>
              流程摘要
            </strong>
            <p>{summary}</p>
          </aside>
        </section>
      </main>
    </WindowShell>
  );
};
