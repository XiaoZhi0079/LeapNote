import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NoteHelperStoreProvider } from '../../app/NoteHelperStore';
import type { NoteHelperState, StageCardBlock } from '../../domain/types';
import { BoardWindow } from './BoardWindow';
import { stageBlockHeight, stageBlockWidth } from './boardElementMetrics';

const sync = (revision: number) => ({
  deletedAt: null,
  deviceId: null,
  revision,
  updatedAt: '2026-05-20T00:00:00.000Z'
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
      currentNodeId: null,
      currentStageBlockId: null,
      createdAt: '2026-05-20T00:00:00.000Z',
      updatedAt: '2026-05-20T00:00:00.000Z',
      sync: sync(1)
    }
  ],
  nodes: [],
  edges: [],
  boardScenes: [],
  stageBlocks: []
});

const renderBoard = async () => {
  localStorage.clear();
  localStorage.setItem('notehelper.state', JSON.stringify(boardStateFixture()));
  render(
    <NoteHelperStoreProvider>
      <BoardWindow cardId="card_1" />
    </NoteHelperStoreProvider>
  );
  await waitFor(() => expect(screen.getByText('完成公测发布')).toBeInTheDocument());
};

const stageBlockFixture = (overrides: Partial<StageCardBlock>): StageCardBlock => ({
  id: 'stage_1',
  cardId: 'card_1',
  sceneElementId: 'scene_stage_1',
  title: '阶段',
  note: '',
  x: 160,
  y: 160,
  colorStatus: 'default',
  createdAt: '2026-05-20T00:00:00.000Z',
  updatedAt: '2026-05-20T00:00:00.000Z',
  sync: sync(1),
  ...overrides
});

const renderBoardWithState = async (state: NoteHelperState) => {
  localStorage.clear();
  localStorage.setItem('notehelper.state', JSON.stringify(state));
  render(
    <NoteHelperStoreProvider>
      <BoardWindow cardId="card_1" />
    </NoteHelperStoreProvider>
  );
  await waitFor(() => expect(screen.getByText('完成公测发布')).toBeInTheDocument());
};

const storedState = (): NoteHelperState => JSON.parse(localStorage.getItem('notehelper.state') ?? '{}') as NoteHelperState;

const firePointer = (target: Element, type: string, x: number, y: number) => {
  const event = new Event(type, { bubbles: true });
  Object.defineProperties(event, {
    clientX: { value: x },
    clientY: { value: y },
    pointerId: { value: 1 }
  });
  fireEvent(target, event);
};

const setSurfaceRect = (surface: Element, left = 20, top = 30) => {
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue({
    left,
    top,
    right: left + 800,
    bottom: top + 600,
    width: 800,
    height: 600,
    x: left,
    y: top,
    toJSON: () => ({})
  } as DOMRect);
};

const setStrokeLayerRect = (left = 20, top = 30, width = 800, height = 600) => {
  const layer = document.querySelector('.freeform-strokes');
  if (!layer) throw new Error('freeform stroke layer is missing');
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({})
  } as DOMRect);
};

const arrowPath = () => document.querySelector('.freeform-arrow > path:not(.freeform-arrow-hit-target)');
const arrowAnchors = () => document.querySelectorAll('.freeform-arrow-anchor');
const arrowAnchorHitTargets = () => document.querySelectorAll('.freeform-arrow-anchor-hit-target');
const pathNumbers = (path: Element | null) => path?.getAttribute('d')?.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
type TestPoint = [number, number];

const bufferedConnectorEndpoints = (start: TestPoint, end: TestPoint): { start: TestPoint; end: TestPoint } => {
  const connectorGap = 10;
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const distance = Math.hypot(dx, dy);
  if (distance <= connectorGap * 2) return { start, end };
  const unitX = dx / distance;
  const unitY = dy / distance;
  return {
    start: [start[0] + unitX * connectorGap, start[1] + unitY * connectorGap],
    end: [end[0] - unitX * connectorGap, end[1] - unitY * connectorGap]
  };
};

const roundedPoint = (point: TestPoint) => `${Math.round(point[0])} ${Math.round(point[1])}`;

const expectedHorizontalBezierPath = (start: TestPoint, end: TestPoint) => {
  const endpoints = bufferedConnectorEndpoints(start, end);
  const dx = endpoints.end[0] - endpoints.start[0];
  const direction = dx >= 0 ? 1 : -1;
  const handle = Math.max(36, Math.min(Math.abs(dx) * 0.55, 160));
  const first: TestPoint = [endpoints.start[0] + handle * direction, endpoints.start[1]];
  const second: TestPoint = [endpoints.end[0] - handle * direction, endpoints.end[1]];
  return `M ${roundedPoint(endpoints.start)} C ${roundedPoint(first)} ${roundedPoint(second)} ${roundedPoint(endpoints.end)}`;
};

const expectedStageArrowPath = (sourceX: number, sourceY: number, targetX: number, targetY: number) =>
  expectedHorizontalBezierPath(
    [sourceX + stageBlockWidth, sourceY + stageBlockHeight / 2],
    [targetX, targetY + stageBlockHeight / 2]
  );

describe('BoardWindow freeform board', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-05-20T08:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test('creates a typed stage block and marks it current', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getByLabelText('阶段标题'), { target: { value: '整理需求' } });
    fireEvent.click(screen.getByRole('button', { name: '标记当前阶段' }));

    await waitFor(() => expect(screen.getByText('当前阶段：整理需求')).toBeInTheDocument());
    await waitFor(() => {
      const state = storedState();
      expect(state.stageBlocks ?? []).toHaveLength(1);
      expect(state.stageBlocks?.[0]).toMatchObject({
        title: '整理需求',
        x: 160,
        y: 160
      });
      expect(state.cards[0]?.currentStageBlockId).toBe(state.stageBlocks?.[0]?.id);
    });
  });

  test('stage cards can be dragged and persist their board position', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);
    await waitFor(() => {
      expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: 160, y: 160 }));
    });

    const stageCard = document.querySelector('.stage-card-block');
    if (!stageCard) throw new Error('stage card is missing');
    firePointer(stageCard, 'pointerdown', 180, 180);
    firePointer(surface, 'pointermove', 260, 245);
    firePointer(surface, 'pointerup', 260, 245);

    await waitFor(() => {
      expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: 240, y: 225 }));
    });
  });

  test('stage card dragging previews movement before persisting on pointer up', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);
    await waitFor(() => {
      expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: 160, y: 160 }));
    });

    const stageCard = document.querySelector('.stage-card-block');
    if (!stageCard) throw new Error('stage card is missing');
    firePointer(stageCard, 'pointerdown', 180, 180);
    firePointer(surface, 'pointermove', 260, 245);

    expect(stageCard).toHaveStyle({ left: '240px', top: '225px' });
    expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: 160, y: 160 }));

    firePointer(surface, 'pointerup', 260, 245);

    await waitFor(() => {
      expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: 240, y: 225 }));
    });
  });

  test('select mode drags a stage card from the card body, not only the small handle', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    const stageCard = document.querySelector('.stage-card-block');
    if (!stageCard) throw new Error('stage card is missing');
    firePointer(stageCard, 'pointerdown', 180, 180);
    firePointer(surface, 'pointermove', 260, 245);
    firePointer(surface, 'pointerup', 260, 245);

    await waitFor(() => {
      expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: 240, y: 225 }));
    });
  });

  test('select mode drags the first stage card horizontally from its title field', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    firePointer(screen.getByLabelText('阶段标题'), 'pointerdown', 190, 185);
    firePointer(surface, 'pointermove', 310, 225);
    firePointer(surface, 'pointerup', 310, 225);

    await waitFor(() => {
      expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: 280, y: 200 }));
    });
  });

  test('stage cards can move beyond the old canvas origin boundary', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    const stageCard = document.querySelector('.stage-card-block');
    if (!stageCard) throw new Error('stage card is missing');
    firePointer(stageCard, 'pointerdown', 180, 180);
    firePointer(surface, 'pointermove', -40, -20);
    firePointer(surface, 'pointerup', -40, -20);

    await waitFor(() => {
      expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: -60, y: -40 }));
    });
  });

  test('select mode drags notes and persists their board position', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    const note = document.querySelector('.freeform-note');
    if (!note) throw new Error('note is missing');
    firePointer(note, 'pointerdown', 280, 240);
    firePointer(surface, 'pointermove', 350, 290);
    firePointer(surface, 'pointerup', 350, 290);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { notes?: Array<{ x?: number; y?: number }> };
      expect(sceneJson.notes?.[0]).toEqual(expect.objectContaining({ x: 330, y: 270 }));
    });
  });

  test('notes can move beyond the old canvas bottom-right boundary', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    const note = document.querySelector('.freeform-note');
    if (!note) throw new Error('note is missing');
    firePointer(note, 'pointerdown', 280, 240);
    firePointer(surface, 'pointermove', 1950, 1280);
    firePointer(surface, 'pointerup', 1950, 1280);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { notes?: Array<{ x?: number; y?: number }> };
      expect(sceneJson.notes?.[0]).toEqual(expect.objectContaining({ x: 1930, y: 1260 }));
    });
  });

  test('stage cards and notes no longer render their local drag or delete buttons', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));

    expect(screen.queryByRole('button', { name: '拖动阶段卡片' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除阶段' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除便签' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '删除选中元素' })).toBeInTheDocument();
  });

  test('selecting a note and pressing delete removes it, and undo restores it', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '删除后要能回来' } });
    const note = document.querySelector('.freeform-note');
    if (!note) throw new Error('note is missing');

    fireEvent.click(note);
    fireEvent.click(screen.getByRole('button', { name: '删除选中元素' }));

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { notes?: unknown[] };
      expect(sceneJson.notes).toHaveLength(0);
    });

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { notes?: Array<{ text?: string }> };
      expect(sceneJson.notes?.[0]).toEqual(expect.objectContaining({ text: '删除后要能回来' }));
    });
  });

  test('select mode drags the board viewport from empty canvas space', async () => {
    await renderBoard();

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    firePointer(surface, 'pointerdown', 500, 300);
    firePointer(surface, 'pointermove', 365, 300);
    firePointer(surface, 'pointerup', 365, 300);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { pan?: number[] };
      expect(sceneJson.pan).toEqual([-135, 0]);
    });
    expect(document.querySelector('.freeform-world')).toHaveStyle({ transform: 'translate(-135px, 0px) scale(1)' });
    expect(surface).toHaveStyle({ backgroundPosition: '-23px 0px', backgroundSize: '28px 28px' });
  });

  test('reset view replaces the old fit-to-canvas action on the infinite board', async () => {
    await renderBoard();

    expect(screen.queryByRole('button', { name: '适应画布' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    firePointer(surface, 'pointerdown', 500, 300);
    firePointer(surface, 'pointermove', 360, 280);
    firePointer(surface, 'pointerup', 360, 280);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { pan?: number[]; zoom?: number };
      expect(sceneJson.pan).toEqual([-140, -20]);
      expect(sceneJson.zoom).toBe(1.1);
    });

    fireEvent.click(screen.getByRole('button', { name: '重置视图' }));

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { pan?: number[]; zoom?: number };
      expect(sceneJson.pan).toEqual([0, 0]);
      expect(sceneJson.zoom).toBe(1);
    });
  });

  test('mouse wheel zooms the board in and out', async () => {
    await renderBoard();

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);

    fireEvent.wheel(surface, { deltaY: -120 });

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { zoom?: number };
      expect(sceneJson.zoom).toBe(1.1);
    });

    fireEvent.wheel(surface, { deltaY: 120 });

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { zoom?: number };
      expect(sceneJson.zoom).toBe(1);
    });
  });

  test('freeform notes do not change current stage', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '一个想法' } });

    await waitFor(() => expect(screen.getByText('当前阶段：未设置当前阶段')).toBeInTheDocument());
    await waitFor(() => {
      const state = storedState();
      expect(state.cards[0]?.currentStageBlockId).toBeNull();
      expect(state.boardScenes?.[0]?.sceneJson).toMatchObject({
        notes: [expect.objectContaining({ text: '一个想法' })]
      });
    });
  });

  test('the free text box tool is removed from the board toolbar', async () => {
    await renderBoard();

    expect(screen.queryByRole('button', { name: '新增文本' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('文本内容')).not.toBeInTheDocument();
  });

  test('hand drawing is saved as scene data without changing current stage', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '手绘' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface);
    firePointer(surface, 'pointerdown', 40, 50);
    firePointer(surface, 'pointermove', 90, 120);
    firePointer(surface, 'pointerup', 90, 120);

    await waitFor(() => {
      const state = storedState();
      expect(state.cards[0]?.currentStageBlockId).toBeNull();
      expect(state.boardScenes?.[0]?.sceneJson).toMatchObject({
        strokes: [expect.objectContaining({ points: [[20, 20], [70, 90]] })]
      });
    });
  });

  test('hand drawing keeps selected color and width', async () => {
    await renderBoard();

    fireEvent.change(screen.getByLabelText('画笔颜色'), { target: { value: '#ef4444' } });
    fireEvent.change(screen.getByLabelText('画笔粗细'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: '手绘' }));

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 10, 15);
    firePointer(surface, 'pointerdown', 30, 35);
    firePointer(surface, 'pointermove', 60, 85);
    firePointer(surface, 'pointerup', 60, 85);

    await waitFor(() => {
      const state = storedState();
      expect(state.boardScenes?.[0]?.sceneJson).toMatchObject({
        strokes: [expect.objectContaining({ color: '#ef4444', width: 8, points: [[20, 20], [50, 70]] })]
      });
    });
  });

  test('hand drawing uses viewport coordinates after the board is panned', async () => {
    await renderBoard();

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);
    firePointer(surface, 'pointerdown', 500, 300);
    firePointer(surface, 'pointermove', 360, 260);
    firePointer(surface, 'pointerup', 360, 260);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { pan?: number[] };
      expect(sceneJson.pan).toEqual([-140, -40]);
    });

    fireEvent.click(screen.getByRole('button', { name: '手绘' }));

    firePointer(surface, 'pointerdown', 170, 140);
    firePointer(surface, 'pointermove', 220, 200);
    firePointer(surface, 'pointerup', 220, 200);

    await waitFor(() => {
      const state = storedState();
      expect(state.boardScenes?.[0]?.sceneJson).toMatchObject({
        strokes: [expect.objectContaining({ points: [[310, 180], [360, 240]] })]
      });
    });
  });

  test('stroke layer is a large virtual plane instead of the old fixed viewbox', async () => {
    await renderBoard();

    const strokeLayer = document.querySelector('.freeform-strokes');
    expect(strokeLayer).toHaveAttribute('viewBox', '-100000 -100000 200000 200000');
    expect(strokeLayer).toHaveStyle({ left: '-100000px', top: '-100000px' });
  });

  test('undo and eraser remove hand-drawn strokes', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '手绘' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface);
    firePointer(surface, 'pointerdown', 40, 50);
    firePointer(surface, 'pointermove', 60, 70);
    firePointer(surface, 'pointerup', 60, 70);

    await waitFor(() => expect((storedState().boardScenes?.[0]?.sceneJson as { strokes?: unknown[] }).strokes).toHaveLength(1));

    firePointer(surface, 'pointerdown', 80, 90);
    firePointer(surface, 'pointermove', 100, 110);
    firePointer(surface, 'pointerup', 100, 110);

    await waitFor(() => expect((storedState().boardScenes?.[0]?.sceneJson as { strokes?: unknown[] }).strokes).toHaveLength(2));

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    await waitFor(() => expect((storedState().boardScenes?.[0]?.sceneJson as { strokes?: unknown[] }).strokes).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: '橡皮擦' }));
    firePointer(surface, 'pointerdown', 40, 50);
    firePointer(surface, 'pointerup', 40, 50);

    await waitFor(() => expect((storedState().boardScenes?.[0]?.sceneJson as { strokes?: unknown[] }).strokes).toHaveLength(0));
  });

  test('eraser removes only the touched part of a stroke', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '手绘' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);
    firePointer(surface, 'pointerdown', 20, 20);
    firePointer(surface, 'pointermove', 80, 80);
    firePointer(surface, 'pointermove', 140, 140);
    firePointer(surface, 'pointermove', 200, 200);
    firePointer(surface, 'pointermove', 260, 260);
    firePointer(surface, 'pointerup', 260, 260);

    await waitFor(() => expect((storedState().boardScenes?.[0]?.sceneJson as { strokes?: unknown[] }).strokes).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: '橡皮擦' }));
    firePointer(surface, 'pointerdown', 140, 140);
    firePointer(surface, 'pointerup', 140, 140);

    await waitFor(() => {
      const strokes = (storedState().boardScenes?.[0]?.sceneJson as { strokes?: Array<{ points: number[][] }> }).strokes ?? [];
      expect(strokes).toHaveLength(2);
      expect(strokes.flatMap((stroke) => stroke.points)).not.toContainEqual([140, 140]);
      expect(strokes.flatMap((stroke) => stroke.points)).toEqual(expect.arrayContaining([[20, 20], [200, 200], [260, 260]]));
    });
  });

  test('a single arrow tool creates stage paths only when both endpoints connect to stage cards', async () => {
    await renderBoard();

    expect(screen.queryByRole('button', { name: '自由箭头' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '追踪箭头' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '箭头' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '整理需求' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '开发验证' } });

    expect(screen.queryByLabelText('阶段左连接点')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('阶段右连接点')).not.toBeInTheDocument();

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    expect(screen.queryByLabelText('阶段左连接点')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('阶段右连接点')).not.toBeInTheDocument();
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);

    await waitFor(() => expect(screen.getByText('追踪链路：整理需求 → 开发验证')).toBeInTheDocument());

    firePointer(surface, 'pointerdown', 190, 190);
    firePointer(surface, 'pointermove', 450, 240);
    firePointer(surface, 'pointerup', 450, 240);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ tracked?: boolean; sourceStageBlockId?: string; targetStageBlockId?: string; sourceRef?: unknown; targetRef?: unknown }>;
      };
      expect(sceneJson.arrows).toHaveLength(1);
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: true,
          sourceStageBlockId: expect.any(String),
          targetStageBlockId: expect.any(String),
          sourceRef: expect.objectContaining({ kind: 'stage' }),
          targetRef: expect.objectContaining({ kind: 'stage' })
        })
      );
    });
  });

  test('tracked arrows follow stage cards after a connected stage card is moved', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '整理需求' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '开发验证' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    let stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);

    await waitFor(() => expect(screen.getByText('追踪链路：整理需求 → 开发验证')).toBeInTheDocument());
    await waitFor(() => {
      expect(arrowPath()).toHaveAttribute('d', expectedStageArrowPath(160, 160, 420, 210));
      expect(arrowPath()).toHaveAttribute('stroke', '#38bdf8');
      expect(arrowPath()).toHaveAttribute('stroke-width', '2');
      expect(arrowPath()).not.toHaveAttribute('marker-end');
      expect(document.querySelector('marker[id^="freeform-arrow-head"]')).not.toBeInTheDocument();
      expect(arrowAnchors()).toHaveLength(2);
    });

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    stageCards = document.querySelectorAll('.stage-card-block');
    const firstStageCard = stageCards[0];
    if (!firstStageCard) throw new Error('stage card is missing');
    firePointer(firstStageCard, 'pointerdown', 180, 180);
    firePointer(surface, 'pointermove', 260, 245);
    firePointer(surface, 'pointerup', 260, 245);

    await waitFor(() => {
      expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: 240, y: 225 }));
      expect(arrowPath()).toHaveAttribute('d', expectedStageArrowPath(240, 225, 420, 210));
    });
  });

  test('legacy tracked stage arrows without refs still render as workflow links', async () => {
    const state = boardStateFixture();
    state.stageBlocks = [
      stageBlockFixture({ id: 'stage_source', sceneElementId: 'scene_stage_source', title: '整理需求', x: 160, y: 160 }),
      stageBlockFixture({ id: 'stage_target', sceneElementId: 'scene_stage_target', title: '开发验证', x: 420, y: 210 })
    ];
    state.boardScenes = [
      {
        cardId: 'card_1',
        sceneJson: {
          notes: [],
          texts: [],
          strokes: [],
          arrows: [
            {
              id: 'arrow_legacy',
              start: [265, 235],
              end: [525, 285],
              color: '#38bdf8',
              width: 2,
              tracked: true,
              sourceStageBlockId: 'stage_source',
              targetStageBlockId: 'stage_target'
            }
          ],
          history: [{ kind: 'arrow', id: 'arrow_legacy' }],
          pan: [0, 0],
          zoom: 1
        },
        updatedAt: '2026-05-20T00:00:00.000Z',
        sync: sync(1)
      }
    ];

    await renderBoardWithState(state);

    await waitFor(() => {
      expect(screen.getByText('追踪链路：整理需求 → 开发验证')).toBeInTheDocument();
      expect(arrowPath()).toHaveAttribute('d', expectedStageArrowPath(160, 160, 420, 210));
      expect(arrowPath()).toHaveAttribute('stroke', '#38bdf8');
      expect(arrowAnchors()).toHaveLength(2);
    });
  });

  test('untracked arrows with stale stage ids do not mark stages as linked', async () => {
    const state = boardStateFixture();
    state.stageBlocks = [
      stageBlockFixture({ id: 'stage_source', sceneElementId: 'scene_stage_source', title: '整理需求', x: 160, y: 160 }),
      stageBlockFixture({ id: 'stage_target', sceneElementId: 'scene_stage_target', title: '开发验证', x: 420, y: 210 })
    ];
    state.boardScenes = [
      {
        cardId: 'card_1',
        sceneJson: {
          notes: [],
          texts: [],
          strokes: [],
          arrows: [
            {
              id: 'arrow_stale_untracked',
              start: [265, 235],
              end: [525, 285],
              color: '#38bdf8',
              width: 2,
              tracked: false,
              sourceStageBlockId: 'stage_source',
              targetStageBlockId: 'stage_target'
            }
          ],
          history: [{ kind: 'arrow', id: 'arrow_stale_untracked' }],
          pan: [0, 0],
          zoom: 1
        },
        updatedAt: '2026-05-20T00:00:00.000Z',
        sync: sync(1)
      }
    ];

    await renderBoardWithState(state);

    await waitFor(() => {
      expect(screen.queryByText(/追踪链路/)).not.toBeInTheDocument();
      expect(document.querySelectorAll('.stage-card-block.is-linked')).toHaveLength(0);
      expect(arrowPath()).toHaveAttribute('d', expect.stringContaining('M 275 237 C'));
      expect(arrowPath()).toHaveAttribute('d', expect.stringContaining('515 283'));
      expect(arrowPath()).not.toHaveAttribute('d', expectedStageArrowPath(160, 160, 420, 210));
    });
  });

  test('arrow tool connects stage cards through the card body without visible connectors', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '整理需求' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '开发验证' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    expect(screen.queryByLabelText('阶段左连接点')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('阶段右连接点')).not.toBeInTheDocument();
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);

    await waitFor(() => {
      expect(screen.getByText('追踪链路：整理需求 → 开发验证')).toBeInTheDocument();
      expect(arrowPath()).toHaveAttribute('d', expectedStageArrowPath(160, 160, 420, 210));
      expect(document.querySelectorAll('.stage-card-block.is-linked')).toHaveLength(2);
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ tracked?: boolean; sourceStageBlockId?: string; targetStageBlockId?: string }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: true,
          sourceStageBlockId: expect.any(String),
          targetStageBlockId: expect.any(String)
        })
      );
    });
  });

  test('arrow tool starts from a stage card body and snaps to a nearby stage card', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '整理需求' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '开发验证' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 404, 284);
    firePointer(surface, 'pointerup', 404, 284);

    await waitFor(() => {
      expect(screen.getByText('追踪链路：整理需求 → 开发验证')).toBeInTheDocument();
      expect(arrowPath()).toHaveAttribute('d', expectedStageArrowPath(160, 160, 420, 210));
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ tracked?: boolean; sourceRef?: { kind?: string }; targetRef?: { kind?: string } }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: true,
          sourceRef: expect.objectContaining({ kind: 'stage' }),
          targetRef: expect.objectContaining({ kind: 'stage' })
        })
      );
    });
  });

  test('notes start visual arrows from their body and snap to nearby stages without tracking', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '风险提示' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getByLabelText('阶段标题'), { target: { value: '验证' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const note = document.querySelector('.freeform-note');
    if (!note) throw new Error('note is missing');
    firePointer(note, 'pointerdown', 310, 250);
    firePointer(surface, 'pointermove', 150, 235);
    firePointer(surface, 'pointerup', 150, 235);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ tracked?: boolean; sourceStageBlockId?: string; targetStageBlockId?: string; sourceRef?: { kind?: string }; targetRef?: { kind?: string } }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: false,
          sourceRef: expect.objectContaining({ kind: 'note' }),
          targetRef: expect.objectContaining({ kind: 'stage' })
        })
      );
      expect(sceneJson.arrows?.[0]?.sourceStageBlockId).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.targetStageBlockId).toBeUndefined();
    });
  });

  test('stage-to-note arrows save as bottom-anchored annotation links without tracking', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getByLabelText('阶段标题'), { target: { value: '验证' } });
    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '补充说明' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCard = document.querySelector('.stage-card-block');
    if (!stageCard) throw new Error('stage card is missing');
    firePointer(stageCard, 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 260, 350);
    firePointer(surface, 'pointerup', 260, 350);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{
          tracked?: boolean;
          sourceRef?: { kind?: string; side?: string };
          targetRef?: { kind?: string; side?: string };
          sourceStageBlockId?: string;
          targetStageBlockId?: string;
        }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: false,
          sourceRef: expect.objectContaining({ kind: 'stage', side: 'bottom' }),
          targetRef: expect.objectContaining({ kind: 'note' })
        })
      );
      expect(sceneJson.arrows?.[0]?.sourceStageBlockId).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.targetStageBlockId).toBeUndefined();
      expect(Number(arrowAnchors()[0]?.getAttribute('cy'))).toBeGreaterThan(300);
      const numbers = pathNumbers(arrowPath());
      expect(numbers[3]).toBeGreaterThan(numbers[1]);
      expect(screen.queryByText(/追踪链路/)).not.toBeInTheDocument();
    });
  });

  test('dragging from a stage to a note previews annotation target and bottom anchor classes', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCard = document.querySelector('.stage-card-block');
    const noteCard = document.querySelector('.freeform-note');
    if (!stageCard || !noteCard) throw new Error('board elements are missing');

    firePointer(stageCard, 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 260, 350);

    expect(stageCard).toHaveClass('is-using-bottom-anchor');
    expect(stageCard.querySelector('.arrow-anchor-dot')).toBeInTheDocument();
    expect(noteCard).toHaveClass('is-arrow-target-annotation');
    expect(noteCard.querySelector('.arrow-anchor-dot')).toBeInTheDocument();
  });

  test('dragging a selected arrow line does not rebind or reshape the automatic connection', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '起点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '旁注' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const note = document.querySelector('.freeform-note');
    if (!note) throw new Error('note is missing');
    firePointer(note, 'pointerdown', 280, 240);
    firePointer(surface, 'pointermove', 820, 260);
    firePointer(surface, 'pointerup', 820, 260);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);
    await waitFor(() => expect(screen.getByText('追踪链路：起点 → 终点')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const arrowHitTarget = document.querySelector('.freeform-arrow-hit-target');
    if (!arrowHitTarget) throw new Error('arrow hit target is missing');
    fireEvent.click(arrowHitTarget);
    const initialPath = arrowPath()?.getAttribute('d');
    firePointer(arrowHitTarget, 'pointerdown', 420, 285);
    firePointer(surface, 'pointermove', 810, 270);
    firePointer(surface, 'pointerup', 810, 270);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ tracked?: boolean; sourceRef?: { kind?: string }; targetRef?: { kind?: string }; sourceStageBlockId?: string; targetStageBlockId?: string }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: true,
          sourceRef: expect.objectContaining({ kind: 'stage' }),
          targetRef: expect.objectContaining({ kind: 'stage' })
        })
      );
      expect(sceneJson.arrows?.[0]?.sourceStageBlockId).toBeTruthy();
      expect(sceneJson.arrows?.[0]?.targetStageBlockId).toBeTruthy();
      expect(arrowPath()).toHaveAttribute('d', initialPath ?? '');
    });
  });

  test('selected arrows keep automatic bezier routing when their line is dragged', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '起点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);
    await waitFor(() => expect(arrowPath()).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const arrowHitTarget = document.querySelector('.freeform-arrow-hit-target');
    if (!arrowHitTarget) throw new Error('arrow hit target is missing');
    fireEvent.click(arrowHitTarget);
    const initialPath = arrowPath()?.getAttribute('d');
    expect(screen.queryByLabelText('调整箭头起点')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('调整箭头终点')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('调整箭头控制点 1')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('新增箭头控制点 1')).not.toBeInTheDocument();
    expect(arrowPath()).toHaveAttribute('stroke', '#38bdf8');
    firePointer(arrowHitTarget, 'pointerdown', 395, 210);
    firePointer(surface, 'pointermove', 510, 160);
    firePointer(surface, 'pointerup', 510, 160);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ controlPoints?: number[][]; bendPoint?: number[] }>;
      };
      expect(sceneJson.arrows?.[0]?.controlPoints).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.bendPoint).toBeUndefined();
      expect(arrowPath()).toHaveAttribute('d', expect.stringContaining('C'));
      expect(arrowPath()).toHaveAttribute('d', initialPath ?? '');
      expect(arrowPath()).toHaveAttribute('stroke', '#38bdf8');
      expect(arrowPath()).not.toHaveAttribute('d', expect.stringContaining('L 510 160'));
    });
  });

  test('selected arrows do not add manual path control points when dragged repeatedly', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '起点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);
    await waitFor(() => expect(arrowPath()).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const arrowHitTarget = document.querySelector('.freeform-arrow-hit-target');
    if (!arrowHitTarget) throw new Error('arrow hit target is missing');
    fireEvent.click(arrowHitTarget);
    const initialPath = arrowPath()?.getAttribute('d');

    firePointer(arrowHitTarget, 'pointerdown', 395, 210);
    firePointer(surface, 'pointermove', 470, 180);
    firePointer(surface, 'pointerup', 470, 180);

    firePointer(arrowHitTarget, 'pointerdown', 445, 232);
    firePointer(surface, 'pointermove', 530, 140);
    firePointer(surface, 'pointerup', 530, 140);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ controlPoints?: number[][]; bendPoint?: number[] }>;
      };
      expect(sceneJson.arrows?.[0]?.controlPoints).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.bendPoint).toBeUndefined();
      expect(arrowPath()).toHaveAttribute('d', initialPath ?? '');
      expect(arrowPath()).toHaveAttribute('d', expect.stringContaining('C'));
      expect(arrowPath()).not.toHaveAttribute('d', expect.stringContaining('L 470 180 L 530 140'));
      expect(screen.queryByLabelText('调整箭头控制点 2')).not.toBeInTheDocument();
    });
  });

  test('selected arrows ignore line drags instead of storing manual control points', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '起点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);
    await waitFor(() => expect(arrowPath()).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const arrowHitTarget = document.querySelector('.freeform-arrow-hit-target');
    if (!arrowHitTarget) throw new Error('arrow hit target is missing');
    fireEvent.click(arrowHitTarget);
    const initialPath = arrowPath()?.getAttribute('d');
    expect(arrowPath()).toHaveAttribute('stroke', '#38bdf8');
    firePointer(arrowHitTarget, 'pointerdown', 390, 255);
    firePointer(surface, 'pointermove', 500, 185);
    firePointer(surface, 'pointerup', 500, 185);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ controlPoints?: number[][]; bendPoint?: number[] }>;
      };
      expect(sceneJson.arrows?.[0]?.controlPoints).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.bendPoint).toBeUndefined();
      expect(arrowPath()).toHaveAttribute('d', initialPath ?? '');
      expect(arrowPath()).toHaveAttribute('d', expect.stringContaining('C'));
      expect(arrowPath()).toHaveAttribute('stroke', '#38bdf8');
    });
  });

  test('a free arrow endpoint can be dragged later to connect a newly added stage card', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getByLabelText('阶段标题'), { target: { value: '起点' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const firstStageCard = document.querySelector('.stage-card-block');
    if (!firstStageCard) throw new Error('stage card is missing');
    firePointer(firstStageCard, 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 560, 240);
    firePointer(surface, 'pointerup', 560, 240);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ tracked?: boolean; sourceRef?: { kind?: string }; targetRef?: unknown }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: false,
          sourceRef: expect.objectContaining({ kind: 'stage' })
        })
      );
      expect(sceneJson.arrows?.[0]).not.toHaveProperty('targetRef');
    });

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });
    fireEvent.click(screen.getByRole('button', { name: '选择' }));

    const anchors = arrowAnchors();
    expect(anchors).toHaveLength(2);
    firePointer(anchors[1], 'pointerdown', 560, 240);
    firePointer(surface, 'pointermove', 430, 235);
    firePointer(surface, 'pointerup', 430, 235);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{
          tracked?: boolean;
          sourceRef?: { kind?: string };
          targetRef?: { kind?: string };
          sourceStageBlockId?: string;
          targetStageBlockId?: string;
        }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: true,
          sourceRef: expect.objectContaining({ kind: 'stage' }),
          targetRef: expect.objectContaining({ kind: 'stage' }),
          sourceStageBlockId: expect.any(String),
          targetStageBlockId: expect.any(String)
        })
      );
      expect(screen.getByText('追踪链路：起点 → 终点')).toBeInTheDocument();
    });
  });

  test('a free arrow endpoint can be dragged from its larger hit target without binding to a stage', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getByLabelText('阶段标题'), { target: { value: '起点' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const firstStageCard = document.querySelector('.stage-card-block');
    if (!firstStageCard) throw new Error('stage card is missing');
    firePointer(firstStageCard, 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 560, 240);
    firePointer(surface, 'pointerup', 560, 240);

    await waitFor(() => expect(arrowAnchorHitTargets()).toHaveLength(2));

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const hitTargets = arrowAnchorHitTargets();
    firePointer(hitTargets[1], 'pointerdown', 560, 240);
    firePointer(surface, 'pointermove', 640, 300);
    firePointer(surface, 'pointerup', 640, 300);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{
          end?: number[];
          tracked?: boolean;
          sourceRef?: { kind?: string };
          targetRef?: unknown;
          sourceStageBlockId?: string;
          targetStageBlockId?: string;
        }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          end: [640, 300],
          tracked: false,
          sourceRef: expect.objectContaining({ kind: 'stage' })
        })
      );
      expect(sceneJson.arrows?.[0]).not.toHaveProperty('targetRef');
      expect(sceneJson.arrows?.[0]?.sourceStageBlockId).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.targetStageBlockId).toBeUndefined();
    });
  });

  test('reconnecting a tracked stage arrow endpoint to a note clears tracking and moves the stage anchor to bottom', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '起点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '风险' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const anchors = arrowAnchors();
    expect(anchors).toHaveLength(2);
    firePointer(anchors[1], 'pointerdown', 420, 285);
    firePointer(surface, 'pointermove', 260, 350);
    firePointer(surface, 'pointerup', 260, 350);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{
          tracked?: boolean;
          sourceRef?: { kind?: string; side?: string };
          targetRef?: { kind?: string; side?: string };
          sourceStageBlockId?: string;
          targetStageBlockId?: string;
        }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: false,
          sourceRef: expect.objectContaining({ kind: 'stage', side: 'bottom' }),
          targetRef: expect.objectContaining({ kind: 'note' })
        })
      );
      expect(sceneJson.arrows?.[0]?.sourceStageBlockId).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.targetStageBlockId).toBeUndefined();
    });
  });

  test('eraser removes arrows from their automatic bezier path', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '起点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);
    await waitFor(() => expect(arrowPath()).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '橡皮擦' }));
    firePointer(surface, 'pointerdown', 402, 300);
    firePointer(surface, 'pointerup', 402, 300);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { arrows?: unknown[] };
      expect(sceneJson.arrows).toHaveLength(0);
    });
  });

  test('eraser samples normalized annotation paths for stale stage-to-note arrows', async () => {
    const state = boardStateFixture();
    state.stageBlocks = [stageBlockFixture({ id: 'stage_source', sceneElementId: 'scene_stage_source', title: '验证', x: 160, y: 160 })];
    state.boardScenes = [
      {
        cardId: 'card_1',
        sceneJson: {
          notes: [{ id: 'note_1', text: '补充说明', x: 260, y: 220 }],
          texts: [],
          strokes: [],
          arrows: [
            {
              id: 'arrow_stale_stage_note',
              start: [370, 235],
              end: [260, 272],
              color: '#0f766e',
              width: 3,
              tracked: false,
              sourceRef: { kind: 'stage', id: 'stage_source', side: 'right' },
              targetRef: { kind: 'note', id: 'note_1', side: 'left' }
            }
          ],
          history: [{ kind: 'arrow', id: 'arrow_stale_stage_note' }],
          pan: [0, 0],
          zoom: 1
        },
        updatedAt: '2026-05-20T00:00:00.000Z',
        sync: sync(1)
      }
    ];

    await renderBoardWithState(state);

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);
    await waitFor(() => {
      expect(Number(arrowAnchors()[0]?.getAttribute('cy'))).toBeGreaterThan(300);
      const numbers = pathNumbers(arrowPath());
      expect(numbers[3]).toBeGreaterThan(numbers[1]);
    });

    fireEvent.click(screen.getByRole('button', { name: '橡皮擦' }));
    firePointer(surface, 'pointerdown', 258, 312);
    firePointer(surface, 'pointerup', 258, 312);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { arrows?: unknown[] };
      expect(sceneJson.arrows).toHaveLength(0);
    });
  });

  test('one stage card can emit multiple tracked branch arrows', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '需求' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '前端' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[2], { target: { value: '后端' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 680, 335);
    firePointer(surface, 'pointerup', 680, 335);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ tracked?: boolean; sourceStageBlockId?: string; targetStageBlockId?: string }>;
      };
      expect(sceneJson.arrows).toHaveLength(2);
      expect(sceneJson.arrows?.every((arrow) => arrow.tracked)).toBe(true);
      expect(new Set(sceneJson.arrows?.map((arrow) => arrow.sourceStageBlockId)).size).toBe(1);
      expect(new Set(sceneJson.arrows?.map((arrow) => arrow.targetStageBlockId)).size).toBe(2);
      expect(screen.getByText('追踪链路：需求 → 前端 / 需求 → 后端')).toBeInTheDocument();
    });
  });

  test('tracked stage arrows reject cycles in the stage order', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '开始' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '结束' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);
    firePointer(stageCards[1], 'pointerdown', 450, 270);
    firePointer(surface, 'pointermove', 370, 235);
    firePointer(surface, 'pointerup', 370, 235);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{ tracked?: boolean; sourceStageBlockId?: string; targetStageBlockId?: string }>;
      };
      expect(sceneJson.arrows).toHaveLength(1);
      expect(screen.getByText('追踪链路：开始 → 结束')).toBeInTheDocument();
    });
  });

  test('notes can emit visual arrows without becoming tracked stage paths', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '风险提示' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getByLabelText('阶段标题'), { target: { value: '验证' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    expect(screen.queryByLabelText('便签左连接点')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('便签右连接点')).not.toBeInTheDocument();
    const note = document.querySelector('.freeform-note');
    if (!note) throw new Error('note is missing');
    firePointer(note, 'pointerdown', 310, 250);
    firePointer(surface, 'pointermove', 160, 235);
    firePointer(surface, 'pointerup', 160, 235);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{
          tracked?: boolean;
          sourceStageBlockId?: string;
          targetStageBlockId?: string;
          sourceRef?: { kind?: string };
          targetRef?: { kind?: string };
        }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: false,
          sourceRef: expect.objectContaining({ kind: 'note' }),
          targetRef: expect.objectContaining({ kind: 'stage' })
        })
      );
      expect(sceneJson.arrows?.[0]?.sourceStageBlockId).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.targetStageBlockId).toBeUndefined();
      expect(screen.queryByText(/追踪链路/)).not.toBeInTheDocument();
    });
  });

  test('note-to-stage arrows save as bottom-anchored annotation links without tracking', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增便签' }));
    fireEvent.change(screen.getByLabelText('便签内容'), { target: { value: '风险提示' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getByLabelText('阶段标题'), { target: { value: '验证' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const note = document.querySelector('.freeform-note');
    if (!note) throw new Error('note is missing');
    firePointer(note, 'pointerdown', 310, 250);
    firePointer(surface, 'pointermove', 160, 235);
    firePointer(surface, 'pointerup', 160, 235);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as {
        arrows?: Array<{
          tracked?: boolean;
          sourceRef?: { kind?: string };
          targetRef?: { kind?: string; side?: string };
          sourceStageBlockId?: string;
          targetStageBlockId?: string;
        }>;
      };
      expect(sceneJson.arrows?.[0]).toEqual(
        expect.objectContaining({
          tracked: false,
          sourceRef: expect.objectContaining({ kind: 'note' }),
          targetRef: expect.objectContaining({ kind: 'stage', side: 'bottom' })
        })
      );
      expect(sceneJson.arrows?.[0]?.sourceStageBlockId).toBeUndefined();
      expect(sceneJson.arrows?.[0]?.targetStageBlockId).toBeUndefined();
      expect(screen.queryByText(/追踪链路/)).not.toBeInTheDocument();
    });
  });

  test('selecting an arrow and pressing delete removes it, and undo restores it', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '起点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);
    await waitFor(() => expect(arrowPath()).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    expect(document.querySelector('.freeform-strokes')).toHaveClass('is-select-mode');
    const arrowHitTarget = document.querySelector('.freeform-arrow-hit-target');
    if (!arrowHitTarget) throw new Error('arrow hit target is missing');
    fireEvent.click(arrowHitTarget);
    fireEvent.click(screen.getByRole('button', { name: '删除选中元素' }));

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { arrows?: unknown[] };
      expect(sceneJson.arrows).toHaveLength(0);
    });

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { arrows?: unknown[] };
      expect(sceneJson.arrows).toHaveLength(1);
      expect(arrowPath()).toBeInTheDocument();
    });
  });

  test('selecting a stage card and pressing delete removes connected arrows, and undo restores both', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '起点' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '终点' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const stageCards = document.querySelectorAll('.stage-card-block');
    firePointer(stageCards[0], 'pointerdown', 220, 220);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(surface, 'pointerup', 420, 285);
    await waitFor(() => expect(arrowPath()).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const firstStageCard = document.querySelector('.stage-card-block');
    if (!firstStageCard) throw new Error('stage card is missing');
    fireEvent.click(firstStageCard);
    fireEvent.click(screen.getByRole('button', { name: '删除选中元素' }));

    await waitFor(() => {
      const state = storedState();
      const sceneJson = state.boardScenes?.[0]?.sceneJson as { arrows?: unknown[] };
      expect(state.stageBlocks).toHaveLength(1);
      expect(sceneJson.arrows).toHaveLength(0);
    });

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));

    await waitFor(() => {
      const state = storedState();
      const sceneJson = state.boardScenes?.[0]?.sceneJson as { arrows?: unknown[] };
      expect(state.stageBlocks).toHaveLength(2);
      expect(sceneJson.arrows).toHaveLength(1);
    });
  });

  test('deleting a stage does not remove untracked arrows that only have stale stage ids', async () => {
    const state = boardStateFixture();
    state.stageBlocks = [
      stageBlockFixture({ id: 'stage_source', sceneElementId: 'scene_stage_source', title: '整理需求', x: 160, y: 160 }),
      stageBlockFixture({ id: 'stage_target', sceneElementId: 'scene_stage_target', title: '开发验证', x: 420, y: 210 })
    ];
    state.boardScenes = [
      {
        cardId: 'card_1',
        sceneJson: {
          notes: [],
          texts: [],
          strokes: [],
          arrows: [
            {
              id: 'arrow_stale_untracked',
              start: [265, 235],
              end: [525, 285],
              color: '#38bdf8',
              width: 2,
              tracked: false,
              sourceStageBlockId: 'stage_source',
              targetStageBlockId: 'stage_target'
            }
          ],
          history: [{ kind: 'arrow', id: 'arrow_stale_untracked' }],
          pan: [0, 0],
          zoom: 1
        },
        updatedAt: '2026-05-20T00:00:00.000Z',
        sync: sync(1)
      }
    ];

    await renderBoardWithState(state);

    const stageCards = document.querySelectorAll('.stage-card-block');
    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    fireEvent.click(stageCards[0]);
    fireEvent.click(screen.getByRole('button', { name: '删除选中元素' }));

    await waitFor(() => {
      const nextState = storedState();
      const sceneJson = nextState.boardScenes?.[0]?.sceneJson as { arrows?: unknown[] };
      expect(nextState.stageBlocks).toHaveLength(1);
      expect(sceneJson.arrows).toHaveLength(1);
    });
  });

});

