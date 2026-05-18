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
  type NodeProps,
  type ReactFlowInstance
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Expand, GitBranchPlus, Minus, MousePointer2, Plus, SquarePlus, Trash2, Upload } from 'lucide-react';
import { memo, useState } from 'react';
import { useNoteHelperStore } from '../../app/NoteHelperStore';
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
    <Handle className="flow-node-handle flow-node-handle-target" type="target" position={Position.Left} />
    {data.isCurrent && <span className="current-badge">当前</span>}
    <input
      className="nodrag nopan"
      aria-label="节点文本"
      value={data.text}
      onChange={(event) => data.onRename(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
    />
    <button className="nodrag nopan" type="button" onClick={data.onSetCurrent}>
      设为当前
    </button>
    <Handle className="flow-node-handle flow-node-handle-source" type="source" position={Position.Right} />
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
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<Node<FlowNodeData>, Edge> | null>(null);
  const [zoom, setZoom] = useState(1);

  if (!card) return <WindowShell title="画板">未找到卡片</WindowShell>;

  const addNode = () => {
    const nodeId = createNodeAction(cardId, '', 160 + nodes.length * 160, 160 + (nodes.length % 3) * 90);
    markCurrentNodeAction(cardId, nodeId);
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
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
  const selectedNode = selectedEdgeId
    ? null
    : (nodes.find((node) => node.id === selectedNodeId) ?? nodes.find((node) => node.id === card.currentNodeId) ?? null);
  const selectedEdge = edges.find((edge) => edge.id === selectedEdgeId) ?? null;

  const createBranchFromSelectedNode = () => {
    if (!selectedNode) return;
    const branchIndex = edges.filter((edge) => edge.sourceNodeId === selectedNode.id).length;
    const nodeId = createNodeAction(cardId, '', selectedNode.x + 220, selectedNode.y + 80 + branchIndex * 70);
    createEdgeAction(cardId, selectedNode.id, nodeId, '分支');
    markCurrentNodeAction(cardId, nodeId);
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
  };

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
      } else if (change.type === 'remove') {
        deleteNodeAction(change.id);
        if (selectedNodeId === change.id) setSelectedNodeId(null);
      }
    }
  };

  const handleEdgeChanges = (changes: EdgeChange[]) => {
    applyEdgeChanges(changes, flowEdges);
    for (const change of changes) {
      if (change.type === 'remove') {
        deleteEdgeAction(change.id);
        if (selectedEdgeId === change.id) setSelectedEdgeId(null);
      }
    }
  };

  const handleConnect = (connection: Connection) => {
    if (!connection.source || !connection.target) return;
    addEdge(connection, flowEdges);
    createEdgeAction(cardId, connection.source, connection.target, '连线');
  };

  const syncZoomFromFlow = (instance = flowInstance) => {
    if (!instance) return;
    setZoom(instance.getZoom());
  };

  const handleZoomIn = () => {
    flowInstance?.zoomIn();
    syncZoomFromFlow();
  };

  const handleZoomOut = () => {
    flowInstance?.zoomOut();
    syncZoomFromFlow();
  };

  const handleFitView = () => {
    flowInstance?.fitView({ padding: 0.22, duration: 180 });
    syncZoomFromFlow();
  };

  const deleteSelectedEdge = () => {
    if (!selectedEdge) return;
    deleteEdgeAction(selectedEdge.id);
    setSelectedEdgeId(null);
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
          <button type="button" aria-label="创建分支" onClick={createBranchFromSelectedNode} disabled={!selectedNode}>
            <GitBranchPlus size={19} />
          </button>
          <button type="button" aria-label="导出">
            <Upload size={19} />
          </button>
          <div className="board-spacer" />
          <div className="board-zoom-controls">
            <button type="button" aria-label="缩小" onClick={handleZoomOut}>
              <Minus size={18} />
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button type="button" aria-label="放大" onClick={handleZoomIn}>
              <Plus size={18} />
            </button>
            <button type="button" aria-label="适应画布" onClick={handleFitView}>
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
            onInit={(instance) => {
              setFlowInstance(instance);
              syncZoomFromFlow(instance);
            }}
            onMoveEnd={(_, viewport) => setZoom(viewport.zoom)}
            onNodeClick={(_, node) => {
              setSelectedNodeId(node.id);
              setSelectedEdgeId(null);
            }}
            onEdgeClick={(_, edge) => {
              setSelectedEdgeId(edge.id);
              setSelectedNodeId(null);
            }}
            onPaneClick={() => {
              setSelectedEdgeId(null);
              setSelectedNodeId(null);
            }}
            fitView
          >
            <Background color="#9bb7b5" gap={36} size={1.3} />
            <MiniMap pannable zoomable />
            <Controls />
          </ReactFlow>
          {selectedEdge && (
            <aside className="edge-inspector">
              <strong>连线属性</strong>
              <label>
                连线文本
                <input
                  className="nodrag nopan"
                  value={selectedEdge.label}
                  onChange={(event) => updateEdgeAction(selectedEdge.id, event.target.value)}
                />
              </label>
              <label>
                连线状态
                <select
                  className="nodrag nopan"
                  aria-label="连线状态"
                  value={selectedEdge.colorStatus}
                  onChange={(event) =>
                    updateEdgeAction(selectedEdge.id, selectedEdge.label, event.target.value as ColorStatus)
                  }
                >
                  <option value="default">默认</option>
                  <option value="pending">待处理</option>
                  <option value="active">进行中</option>
                  <option value="done">完成</option>
                  <option value="blocked">阻塞</option>
                </select>
              </label>
              <button type="button" aria-label="删除连线" onClick={deleteSelectedEdge}>
                <Trash2 size={14} />
                删除连线
              </button>
            </aside>
          )}
          {selectedNode && (
            <aside className="node-inspector">
              <strong>节点属性</strong>
              <label>
                文本
                <input
                  className="nodrag nopan"
                  value={selectedNode.text}
                  onChange={(event) =>
                    updateNodeAction(selectedNode.id, event.target.value, selectedNode.x, selectedNode.y)
                  }
                />
              </label>
              <label>
                状态
                <select
                  className="nodrag nopan"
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
        </section>
      </main>
    </WindowShell>
  );
};
