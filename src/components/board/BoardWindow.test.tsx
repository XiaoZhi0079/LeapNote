import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NoteHelperStoreProvider } from '../../app/NoteHelperStore';
import type { NoteHelperState } from '../../domain/types';
import { BoardWindow } from './BoardWindow';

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
    fireEvent.click(screen.getByRole('button', { name: '设为当前阶段' }));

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

    const stageCard = document.querySelector('.stage-card-block');
    if (!stageCard) throw new Error('stage card is missing');
    firePointer(stageCard, 'pointerdown', 180, 180);
    firePointer(surface, 'pointermove', 260, 245);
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
    firePointer(surface, 'pointermove', 360, 300);
    firePointer(surface, 'pointerup', 360, 300);

    await waitFor(() => {
      const sceneJson = storedState().boardScenes?.[0]?.sceneJson as { pan?: number[] };
      expect(sceneJson.pan).toEqual([-140, 0]);
    });
    expect(document.querySelector('.freeform-world')).toHaveStyle({ transform: 'translate(-140px, 0px) scale(1)' });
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

  test('hand drawing uses the rendered stroke layer coordinates instead of the outer surface', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '手绘' }));
    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(120, 80, 900, 600);

    firePointer(surface, 'pointerdown', 170, 140);
    firePointer(surface, 'pointermove', 220, 200);
    firePointer(surface, 'pointerup', 220, 200);

    await waitFor(() => {
      const state = storedState();
      expect(state.boardScenes?.[0]?.sceneJson).toMatchObject({
        strokes: [expect.objectContaining({ points: [[100, 120], [200, 240]] })]
      });
    });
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
    expect(screen.getAllByLabelText('阶段左连接点')).toHaveLength(2);
    expect(screen.getAllByLabelText('阶段右连接点')).toHaveLength(2);
    firePointer(screen.getAllByLabelText('阶段右连接点')[0], 'pointerdown', 370, 235);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(screen.getAllByLabelText('阶段左连接点')[1], 'pointerup', 420, 285);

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
          sourceRef: expect.objectContaining({ kind: 'stage', side: 'right' }),
          targetRef: expect.objectContaining({ kind: 'stage', side: 'left' })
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
    firePointer(screen.getAllByLabelText('阶段右连接点')[0], 'pointerdown', 370, 235);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(screen.getAllByLabelText('阶段左连接点')[1], 'pointerup', 420, 285);

    await waitFor(() => expect(screen.getByText('追踪链路：整理需求 → 开发验证')).toBeInTheDocument());
    const trackedLine = () => document.querySelector('.freeform-arrow line');
    await waitFor(() => {
      expect(trackedLine()).toHaveAttribute('x1', '370');
      expect(trackedLine()).toHaveAttribute('y1', '235');
      expect(trackedLine()).toHaveAttribute('x2', '420');
      expect(trackedLine()).toHaveAttribute('y2', '285');
    });

    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    const firstStageCard = document.querySelector('.stage-card-block');
    if (!firstStageCard) throw new Error('stage card is missing');
    firePointer(firstStageCard, 'pointerdown', 180, 180);
    firePointer(surface, 'pointermove', 260, 245);
    firePointer(surface, 'pointerup', 260, 245);

    await waitFor(() => {
      expect(storedState().stageBlocks?.[0]).toEqual(expect.objectContaining({ x: 240, y: 225 }));
      expect(trackedLine()).toHaveAttribute('x1', '450');
      expect(trackedLine()).toHaveAttribute('y1', '300');
      expect(trackedLine()).toHaveAttribute('x2', '420');
      expect(trackedLine()).toHaveAttribute('y2', '285');
    });
  });

  test('arrow tool connects stage cards through visible card connectors', async () => {
    await renderBoard();

    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[0], { target: { value: '整理需求' } });
    fireEvent.click(screen.getByRole('button', { name: '新增阶段' }));
    fireEvent.change(screen.getAllByLabelText('阶段标题')[1], { target: { value: '开发验证' } });

    const surface = screen.getByLabelText('自由白板画布');
    setSurfaceRect(surface, 0, 0);
    setStrokeLayerRect(0, 0, 1800, 1200);

    fireEvent.click(screen.getByRole('button', { name: '箭头' }));
    const sourceRightConnector = screen.getAllByLabelText('阶段右连接点')[0];
    const targetLeftConnector = screen.getAllByLabelText('阶段左连接点')[1];
    firePointer(sourceRightConnector, 'pointerdown', 370, 235);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(targetLeftConnector, 'pointerup', 420, 285);

    await waitFor(() => {
      expect(screen.getByText('追踪链路：整理需求 → 开发验证')).toBeInTheDocument();
      expect(document.querySelector('.freeform-arrow line')).toHaveAttribute('x1', '370');
      expect(document.querySelector('.freeform-arrow line')).toHaveAttribute('x2', '420');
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
    const rightConnectors = screen.getAllByLabelText('阶段右连接点');
    const leftConnectors = screen.getAllByLabelText('阶段左连接点');
    firePointer(rightConnectors[0], 'pointerdown', 370, 235);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(leftConnectors[1], 'pointerup', 420, 285);
    firePointer(rightConnectors[0], 'pointerdown', 370, 235);
    firePointer(surface, 'pointermove', 680, 335);
    firePointer(leftConnectors[2], 'pointerup', 680, 335);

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
    firePointer(screen.getAllByLabelText('阶段右连接点')[0], 'pointerdown', 370, 235);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(screen.getAllByLabelText('阶段左连接点')[1], 'pointerup', 420, 285);
    firePointer(screen.getAllByLabelText('阶段左连接点')[1], 'pointerdown', 420, 285);
    firePointer(surface, 'pointermove', 370, 235);
    firePointer(screen.getAllByLabelText('阶段右连接点')[0], 'pointerup', 370, 235);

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
    expect(screen.getAllByLabelText('便签右连接点')).toHaveLength(1);
    firePointer(screen.getByLabelText('便签右连接点'), 'pointerdown', 430, 280);
    firePointer(surface, 'pointermove', 160, 235);
    firePointer(screen.getByLabelText('阶段左连接点'), 'pointerup', 160, 235);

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
    firePointer(screen.getAllByLabelText('阶段右连接点')[0], 'pointerdown', 370, 235);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(screen.getAllByLabelText('阶段左连接点')[1], 'pointerup', 420, 285);
    await waitFor(() => expect(document.querySelector('.freeform-arrow line')).toBeInTheDocument());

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
      expect(document.querySelector('.freeform-arrow line')).toBeInTheDocument();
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
    firePointer(screen.getAllByLabelText('阶段右连接点')[0], 'pointerdown', 370, 235);
    firePointer(surface, 'pointermove', 420, 285);
    firePointer(screen.getAllByLabelText('阶段左连接点')[1], 'pointerup', 420, 285);
    await waitFor(() => expect(document.querySelector('.freeform-arrow line')).toBeInTheDocument());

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

});
