import { describe, expect, test, vi } from 'vitest';
import { createInitialState } from './defaults';
import { createCard, createEdge, createNode, createStageCardBlock, detachCard, dockCardAt, saveBoardScene } from './mutations';
import type { NoteHelperState } from './types';
import { TauriSqliteRepository, type SqlDatabase } from './tauriSqliteRepository';

type MockRow = Record<string, unknown>;
type MockTableName =
  | 'cards'
  | 'nodes'
  | 'edges'
  | 'stage_blocks'
  | 'board_scenes'
  | 'scene_notes'
  | 'scene_texts'
  | 'scene_strokes'
  | 'scene_arrows'
  | 'scene_history';

const mockTableNames: MockTableName[] = [
  'cards',
  'nodes',
  'edges',
  'stage_blocks',
  'board_scenes',
  'scene_notes',
  'scene_texts',
  'scene_strokes',
  'scene_arrows',
  'scene_history'
];

const createMockDatabase = (options: { rejectManualTransactions?: boolean } = {}): SqlDatabase & {
  kv: Record<string, string | null>;
  tables: Record<MockTableName, MockRow[]>;
  statements: string[];
} => {
  const kv: Record<string, string | null> = {};
  const statements: string[] = [];
  const tables: Record<MockTableName, MockRow[]> = {
    cards: [],
    nodes: [],
    edges: [],
    stage_blocks: [],
    board_scenes: [],
    scene_notes: [],
    scene_texts: [],
    scene_strokes: [],
    scene_arrows: [],
    scene_history: []
  };

  const upsertRow = (table: MockTableName, row: MockRow, matches: (existing: MockRow) => boolean) => {
    const existingIndex = tables[table].findIndex(matches);
    if (existingIndex >= 0) {
      tables[table][existingIndex] = row;
      return;
    }
    tables[table].push(row);
  };

  return {
    kv,
    tables,
    statements,
    async execute(sql, params) {
      statements.push(sql);
      if (/^(BEGIN|COMMIT|ROLLBACK)\b/i.test(sql)) {
        if (options.rejectManualTransactions) throw new Error(`manual transaction statement rejected: ${sql}`);
        return { rowsAffected: 0 };
      }
      if (sql.includes('INSERT INTO kv_store')) {
        kv[String(params?.[0])] = String(params?.[1] ?? '');
        return { rowsAffected: 1 };
      }
      if (sql.includes('DELETE FROM kv_store')) {
        delete kv[String(params?.[0])];
        return { rowsAffected: 1 };
      }
      const entityDelete = sql.match(/^DELETE FROM (cards|nodes|edges|stage_blocks) WHERE id = \?/i)?.[1] as
        | MockTableName
        | undefined;
      if (entityDelete) {
        tables[entityDelete] = tables[entityDelete].filter((row) => row.id !== params?.[0]);
        return { rowsAffected: 1 };
      }
      if (/^DELETE FROM board_scenes WHERE card_id = \?/i.test(sql)) {
        tables.board_scenes = tables.board_scenes.filter((row) => row.card_id !== params?.[0]);
        return { rowsAffected: 1 };
      }
      const sceneElementDelete = sql.match(
        /^DELETE FROM (scene_notes|scene_texts|scene_strokes|scene_arrows) WHERE card_id = \? AND id = \?/i
      )?.[1] as MockTableName | undefined;
      if (sceneElementDelete) {
        tables[sceneElementDelete] = tables[sceneElementDelete].filter(
          (row) => row.card_id !== params?.[0] || row.id !== params?.[1]
        );
        return { rowsAffected: 1 };
      }
      const sceneElementCardDelete = sql.match(
        /^DELETE FROM (scene_notes|scene_texts|scene_strokes|scene_arrows) WHERE card_id = \?/i
      )?.[1] as MockTableName | undefined;
      if (sceneElementCardDelete) {
        tables[sceneElementCardDelete] = tables[sceneElementCardDelete].filter((row) => row.card_id !== params?.[0]);
        return { rowsAffected: 1 };
      }
      if (/^DELETE FROM scene_history WHERE card_id = \? AND position = \?/i.test(sql)) {
        tables.scene_history = tables.scene_history.filter(
          (row) => row.card_id !== params?.[0] || row.position !== params?.[1]
        );
        return { rowsAffected: 1 };
      }
      if (/^DELETE FROM scene_history WHERE card_id = \?/i.test(sql)) {
        tables.scene_history = tables.scene_history.filter((row) => row.card_id !== params?.[0]);
        return { rowsAffected: 1 };
      }
      const deletedTable = sql.match(/DELETE FROM ([a-z_]+)/i)?.[1] as MockTableName | undefined;
      if (deletedTable && mockTableNames.includes(deletedTable)) {
        tables[deletedTable] = [];
        return { rowsAffected: 1 };
      }
      const insertedTable = sql.match(/INSERT INTO ([a-z_]+)/i)?.[1] as MockTableName | undefined;
      if (insertedTable && mockTableNames.includes(insertedTable)) {
        if (insertedTable === 'board_scenes') {
          const row = {
            card_id: params?.[0],
            position: params?.[1],
            data: params?.[2],
            pan_x: params?.[3],
            pan_y: params?.[4],
            zoom: params?.[5],
            fallback_scene_json: params?.[6],
            updated_at: params?.[7]
          };
          upsertRow(insertedTable, row, (existing) => existing.card_id === row.card_id);
          return { rowsAffected: 1 };
        }
        if (insertedTable.startsWith('scene_')) {
          const row = {
            card_id: params?.[0],
            id: insertedTable === 'scene_history' ? undefined : params?.[1],
            position: insertedTable === 'scene_history' ? params?.[1] : params?.[2],
            data: insertedTable === 'scene_history' ? params?.[2] : params?.[3],
            updated_at: insertedTable === 'scene_history' ? params?.[3] : params?.[4]
          };
          upsertRow(insertedTable, row, (existing) =>
            insertedTable === 'scene_history'
              ? existing.card_id === row.card_id && existing.position === row.position
              : existing.card_id === row.card_id && existing.id === row.id
          );
          return { rowsAffected: 1 };
        }
        const row = {
          id: params?.[0],
          position: params?.[1],
          data: params?.[2],
          updated_at: params?.[3]
        };
        upsertRow(insertedTable, row, (existing) => existing.id === row.id);
      }
      return { rowsAffected: 1 };
    },
    async select<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
      if (sql.includes('SELECT value FROM kv_store')) {
        const value = kv[String(params?.[0])];
        return (value == null ? [] : [{ value }]) as T[];
      }
      const orderedRows = (tableName: MockTableName) =>
        [...tables[tableName]].sort((left, right) => Number(left.position) - Number(right.position));
      const wholeTable = sql.match(/SELECT data FROM (cards|nodes|edges|stage_blocks) ORDER BY position/i)?.[1] as
        | MockTableName
        | undefined;
      if (wholeTable) {
        return orderedRows(wholeTable).map((row) => ({ data: row.data })) as T[];
      }
      const entityIdTable = sql.match(/^SELECT id FROM (cards|nodes|edges|stage_blocks)$/i)?.[1] as
        | MockTableName
        | undefined;
      if (entityIdTable) {
        return tables[entityIdTable].map((row) => ({ id: row.id })) as T[];
      }
      if (sql.includes('SELECT card_id, data, pan_x, pan_y, zoom, fallback_scene_json FROM board_scenes')) {
        return orderedRows('board_scenes').map((row) => ({
          card_id: row.card_id,
          data: row.data,
          pan_x: row.pan_x,
          pan_y: row.pan_y,
          zoom: row.zoom,
          fallback_scene_json: row.fallback_scene_json
        })) as T[];
      }
      if (/^SELECT card_id FROM board_scenes$/i.test(sql)) {
        return tables.board_scenes.map((row) => ({ card_id: row.card_id })) as T[];
      }
      const sceneTable = sql.match(/SELECT data FROM (scene_[a-z]+) WHERE card_id = \? ORDER BY position/i)?.[1] as
        | MockTableName
        | undefined;
      if (sceneTable) {
        return orderedRows(sceneTable)
          .filter((row) => row.card_id === params?.[0])
          .map((row) => ({ data: row.data })) as T[];
      }
      const sceneIdTable = sql.match(
        /^SELECT id FROM (scene_notes|scene_texts|scene_strokes|scene_arrows) WHERE card_id = \?/i
      )?.[1] as MockTableName | undefined;
      if (sceneIdTable) {
        return tables[sceneIdTable].filter((row) => row.card_id === params?.[0]).map((row) => ({ id: row.id })) as T[];
      }
      if (/^SELECT position FROM scene_history WHERE card_id = \?/i.test(sql)) {
        return tables.scene_history
          .filter((row) => row.card_id === params?.[0])
          .map((row) => ({ position: row.position })) as T[];
      }
      return [];
    }
  };
};

const structuredStateFixture = (): NoteHelperState => {
  const withCard = createCard(createInitialState(), {
    id: 'card_1',
    title: '新的目标',
    goal: '从空白开始',
    now: '2026-05-13T00:00:00.000Z'
  });
  const withNode = createNode(withCard, {
    id: 'node_1',
    cardId: 'card_1',
    text: '旧节点',
    x: 80,
    y: 120,
    now: '2026-05-13T00:01:00.000Z'
  });
  const withEdge = createEdge(withNode, {
    id: 'edge_1',
    cardId: 'card_1',
    sourceNodeId: 'node_1',
    targetNodeId: 'node_1',
    label: '关联',
    now: '2026-05-13T00:02:00.000Z'
  });
  const withStage = createStageCardBlock(withEdge, {
    id: 'stage_1',
    cardId: 'card_1',
    sceneElementId: 'scene_stage_1',
    title: '阶段一',
    x: 160,
    y: 180,
    now: '2026-05-13T00:03:00.000Z'
  });
  return saveBoardScene(
    withStage,
    'card_1',
    {
      notes: [{ id: 'note_1', text: '便签', x: 260, y: 220 }],
      texts: [{ id: 'text_1', text: '文本', x: 300, y: 260 }],
      strokes: [{ id: 'stroke_1', points: [[1, 2], [3, 4]], color: '#0f766e', width: 3 }],
      arrows: [
        {
          id: 'arrow_1',
          start: [10, 20],
          end: [80, 120],
          color: '#0f766e',
          width: 2,
          tracked: false
        }
      ],
      history: [{ kind: 'note', id: 'note_1' }],
      pan: [12, 24],
      zoom: 1.1
    },
    '2026-05-13T00:04:00.000Z'
  );
};

describe('TauriSqliteRepository', () => {
  test('loads empty state when sqlite has no saved state', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));

    await expect(repository.loadState()).resolves.toEqual(createInitialState());
  });

  test('saves and loads state through normalized sqlite tables', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));
    const state = structuredStateFixture();

    await repository.saveState(state);

    expect(db.kv.state).toBeUndefined();
    expect(db.kv.storageFormat).toBe('structured-v1');
    expect(db.tables.cards).toHaveLength(1);
    expect(db.tables.nodes).toHaveLength(1);
    expect(db.tables.edges).toHaveLength(1);
    expect(db.tables.stage_blocks).toHaveLength(1);
    expect(db.tables.board_scenes).toHaveLength(1);
    expect(db.tables.scene_notes).toHaveLength(1);
    expect(db.tables.scene_texts).toHaveLength(1);
    expect(db.tables.scene_strokes).toHaveLength(1);
    expect(db.tables.scene_arrows).toHaveLength(1);
    expect(db.tables.scene_history).toHaveLength(1);
    await expect(repository.loadState()).resolves.toEqual(state);
  });

  test('saves structured state when sqlite driver rejects manual transaction statements', async () => {
    const db = createMockDatabase({ rejectManualTransactions: true });
    const repository = new TauriSqliteRepository(Promise.resolve(db));
    const state = structuredStateFixture();

    await repository.saveState(state);

    expect(db.statements.some((statement) => /^(BEGIN|COMMIT|ROLLBACK)\b/i.test(statement))).toBe(false);
    expect(db.tables.cards).toHaveLength(1);
    expect(db.kv.storageFormat).toBe('structured-v1');
  });

  test('saves structured state incrementally without clearing whole tables', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));
    const state = structuredStateFixture();
    await repository.saveState(state);
    db.statements.length = 0;

    const nextState: NoteHelperState = {
      ...state,
      stageBlocks: [],
      boardScenes: []
    };

    await repository.saveState(nextState);

    expect(db.statements).not.toContain('DELETE FROM cards');
    expect(db.statements).not.toContain('DELETE FROM nodes');
    expect(db.statements).not.toContain('DELETE FROM edges');
    expect(db.statements).not.toContain('DELETE FROM stage_blocks');
    expect(db.statements).not.toContain('DELETE FROM board_scenes');
    expect(db.statements).not.toContain('DELETE FROM scene_notes');
    expect(db.statements).not.toContain('DELETE FROM scene_texts');
    expect(db.statements).not.toContain('DELETE FROM scene_strokes');
    expect(db.statements).not.toContain('DELETE FROM scene_arrows');
    expect(db.statements).not.toContain('DELETE FROM scene_history');
    await expect(repository.loadState()).resolves.toEqual(nextState);
  });

  test('console-scoped saves preserve board-owned data from sqlite', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));
    const state = structuredStateFixture();
    const stateWithCurrentStage: NoteHelperState = {
      ...state,
      cards: state.cards.map((card) => ({ ...card, currentStageBlockId: 'stage_1' }))
    };
    await repository.saveState(stateWithCurrentStage);

    const staleConsoleState: NoteHelperState = {
      ...stateWithCurrentStage,
      cards: stateWithCurrentStage.cards.map((card) => ({
        ...card,
        title: '控制台改名',
        currentStageBlockId: null
      })),
      stageBlocks: [],
      boardScenes: []
    };

    await repository.saveState(staleConsoleState, { scope: 'console' });

    const loadedState = await repository.loadState();
    expect(loadedState.cards[0]).toMatchObject({
      title: '控制台改名',
      currentStageBlockId: 'stage_1'
    });
    expect(loadedState.stageBlocks).toHaveLength(1);
    expect(loadedState.boardScenes).toHaveLength(1);
    expect((loadedState.boardScenes?.[0].sceneJson as { notes: unknown[] }).notes).toHaveLength(1);
  });

  test('board-scoped saves preserve console-owned card fields from sqlite', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));
    const state = structuredStateFixture();
    const consoleState: NoteHelperState = {
      ...state,
      cards: state.cards.map((card) => ({ ...card, title: '控制台标题', currentStageBlockId: null }))
    };
    await repository.saveState(consoleState);

    const boardState = saveBoardScene(
      {
        ...consoleState,
        cards: consoleState.cards.map((card) => ({
          ...card,
          title: '画板旧标题',
          currentStageBlockId: 'stage_1'
        }))
      },
      'card_1',
      {
        notes: [{ id: 'note_2', text: '画板新便签', x: 320, y: 240 }],
        texts: [],
        strokes: [],
        arrows: [],
        history: [{ kind: 'note', id: 'note_2' }],
        pan: [0, 0],
        zoom: 1
      },
      '2026-05-13T00:05:00.000Z'
    );

    await repository.saveState(boardState, { scope: { kind: 'board', cardId: 'card_1' } });

    const loadedState = await repository.loadState();
    expect(loadedState.cards[0]).toMatchObject({
      title: '控制台标题',
      currentStageBlockId: 'stage_1'
    });
    expect((loadedState.boardScenes?.[0].sceneJson as { notes: Array<{ id: string }> }).notes).toEqual([
      expect.objectContaining({ id: 'note_2' })
    ]);
  });

  test('detached-card scoped saves cannot re-detach a card already docked by the console', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));
    const baseState = structuredStateFixture();
    const detachedSnapshot = detachCard(baseState, 'card_1', '2026-05-13T00:05:00.000Z', { x: 640, y: 360 });
    await repository.saveState(detachedSnapshot);

    const consoleDockedState = dockCardAt(detachedSnapshot, 'card_1', 0, '2026-05-13T00:06:00.000Z');
    await repository.saveState(consoleDockedState, { scope: 'console' });

    const staleDetachedState = {
      ...detachedSnapshot,
      cards: detachedSnapshot.cards.map((card) => ({
        ...card,
        goal: '独立窗口晚到的文本',
        updatedAt: '2026-05-13T00:07:00.000Z'
      }))
    };
    await repository.saveState(staleDetachedState, { scope: { kind: 'detached-card', cardId: 'card_1' } });

    const loadedState = await repository.loadState();
    expect(loadedState.cards[0]).toMatchObject({
      id: 'card_1',
      goal: '独立窗口晚到的文本',
      placement: 'slot'
    });
    expect(loadedState.cards[0]).not.toHaveProperty('detachedPosition');
  });

  test('migrates legacy kv state into normalized sqlite tables on load', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));
    const state = structuredStateFixture();
    db.kv.state = JSON.stringify(state);

    await expect(repository.loadState()).resolves.toEqual(state);

    expect(db.kv.storageFormat).toBe('structured-v1');
    expect(db.tables.cards).toHaveLength(1);
    expect(db.tables.board_scenes).toHaveLength(1);
    expect(db.tables.scene_notes).toHaveLength(1);
  });

  test('appends and removes outbox items', async () => {
    const db = createMockDatabase();
    const repository = new TauriSqliteRepository(Promise.resolve(db));

    await repository.appendOutbox({
      id: 'outbox_1',
      entityType: 'card',
      entityId: 'card_1',
      operation: 'upsert',
      payload: { id: 'card_1' },
      createdAt: '2026-05-13T00:00:00.000Z'
    });

    expect(await repository.listOutbox()).toHaveLength(1);
    await repository.removeOutbox(['outbox_1']);
    expect(await repository.listOutbox()).toHaveLength(0);
  });

  test('creates sqlite database via plugin loader', async () => {
    const load = vi.fn().mockResolvedValue(createMockDatabase());

    await TauriSqliteRepository.create(load);

    expect(load).toHaveBeenCalledWith('sqlite:notehelper.db');
  });
});
