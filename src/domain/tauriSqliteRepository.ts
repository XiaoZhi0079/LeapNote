import { createInitialState } from './defaults';
import type { NoteHelperRepository, OutboxItem, SaveStateOptions, SaveStateScope } from './repository';
import type { BoardEdge, BoardNode, BoardScene, Card, NoteHelperState, StageCardBlock } from './types';

export type SqlDatabase = {
  execute(sql: string, params?: unknown[]): Promise<unknown>;
  select<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
};

export type SqliteLoader = (url: string) => Promise<SqlDatabase>;

const dbUrl = 'sqlite:notehelper.db';
const stateKey = 'state';
const revisionKey = 'stateRevision';
const outboxKey = 'outbox';
const cursorKey = 'syncCursor';
const storageFormatKey = 'storageFormat';
const structuredStorageFormat = 'structured-v1';

const entityTables = ['cards', 'nodes', 'edges', 'stage_blocks'] as const;
const sceneElementTables = ['scene_notes', 'scene_texts', 'scene_strokes', 'scene_arrows'] as const;

type EntityTable = (typeof entityTables)[number];
type SceneElementTable = (typeof sceneElementTables)[number];

type BoardSceneRow = {
  card_id: string;
  data: string;
  pan_x: number | null;
  pan_y: number | null;
  zoom: number | null;
  fallback_scene_json: string;
};

const parseJson = <T>(raw: string | null | undefined, fallback: T): T => {
  if (!raw) return fallback;
  return JSON.parse(raw) as T;
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object';

const hasFreeformSceneShape = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) &&
  (Array.isArray(value.notes) ||
    Array.isArray(value.texts) ||
    Array.isArray(value.strokes) ||
    Array.isArray(value.arrows) ||
    Array.isArray(value.history) ||
    Array.isArray(value.pan) ||
    typeof value.zoom === 'number');

const readArray = (sceneJson: unknown, key: string): unknown[] =>
  isRecord(sceneJson) && Array.isArray(sceneJson[key]) ? (sceneJson[key] as unknown[]) : [];

const readPanCoordinate = (sceneJson: unknown, index: 0 | 1): number | null => {
  if (!isRecord(sceneJson) || !Array.isArray(sceneJson.pan)) return null;
  const value = sceneJson.pan[index];
  return typeof value === 'number' ? value : null;
};

const sceneBaseJson = (sceneJson: unknown): unknown => {
  if (!hasFreeformSceneShape(sceneJson)) return sceneJson;
  if (!isRecord(sceneJson)) return {};
  const { notes: _notes, texts: _texts, strokes: _strokes, arrows: _arrows, history: _history, ...baseJson } = sceneJson;
  return baseJson;
};

export class TauriSqliteRepository implements NoteHelperRepository {
  constructor(private readonly databasePromise: Promise<SqlDatabase>) {}

  static async create(loader?: SqliteLoader): Promise<TauriSqliteRepository> {
    const loadDatabase = loader ?? (await import('@tauri-apps/plugin-sql')).default.load;
    return new TauriSqliteRepository(loadDatabase(dbUrl));
  }

  async loadState(): Promise<NoteHelperState> {
    await this.ensureSchema();
    const legacyState = await this.loadLegacyState();
    if (legacyState) {
      await this.saveState(legacyState);
      await this.deleteValue(stateKey);
      return legacyState;
    }

    return this.loadStructuredState();
  }

  async saveState(state: NoteHelperState, options: SaveStateOptions = {}): Promise<void> {
    await this.ensureSchema();
    const stateToSave =
      options.scope && options.scope !== 'full' ? await this.mergeStateForScope(state, options.scope) : state;
    await this.syncStructuredState(stateToSave);
    await this.writeValueWithoutSchemaCheck(storageFormatKey, structuredStorageFormat);
    await this.writeValueWithoutSchemaCheck(revisionKey, new Date().toISOString());
  }

  private async loadStructuredState(): Promise<NoteHelperState> {
    const hasStructuredData = await this.hasStructuredData();
    if (!hasStructuredData) return createInitialState();

    return {
      cards: await this.readEntityTable<NoteHelperState['cards'][number]>('cards'),
      nodes: await this.readEntityTable<NoteHelperState['nodes'][number]>('nodes'),
      edges: await this.readEntityTable<NoteHelperState['edges'][number]>('edges'),
      boardScenes: await this.readBoardScenes(),
      stageBlocks: await this.readEntityTable<NonNullable<NoteHelperState['stageBlocks']>[number]>('stage_blocks')
    };
  }

  private async mergeStateForScope(state: NoteHelperState, scope: Exclude<SaveStateScope, 'full'>): Promise<NoteHelperState> {
    const current = await this.loadStructuredState();
    if (scope === 'console') return this.mergeConsoleState(state, current);
    if (scope.kind === 'detached-card') return this.mergeDetachedCardState(state, current, scope.cardId);
    return this.mergeBoardState(state, current, scope.cardId);
  }

  private mergeConsoleState(state: NoteHelperState, current: NoteHelperState): NoteHelperState {
    const currentCardsById = new Map(current.cards.map((card) => [card.id, card]));
    const nextCardIds = new Set(state.cards.map((card) => card.id));
    return {
      ...state,
      cards: state.cards.map((card) => this.mergeConsoleOwnedCard(card, currentCardsById.get(card.id))),
      nodes: current.nodes.filter((node) => nextCardIds.has(node.cardId)),
      edges: current.edges.filter((edge) => nextCardIds.has(edge.cardId)),
      boardScenes: (current.boardScenes ?? []).filter((scene) => nextCardIds.has(scene.cardId)),
      stageBlocks: (current.stageBlocks ?? []).filter((stageBlock) => nextCardIds.has(stageBlock.cardId))
    };
  }

  private mergeDetachedCardState(state: NoteHelperState, current: NoteHelperState, cardId: string): NoteHelperState {
    const nextCard = state.cards.find((card) => card.id === cardId);
    if (!nextCard) return current;
    const currentCard = current.cards.find((card) => card.id === cardId);
    return {
      ...current,
      cards: currentCard
        ? current.cards.map((card) =>
            card.id === cardId ? this.mergeDetachedCardWindowState(nextCard, currentCard) : card
          )
        : [...current.cards, nextCard]
    };
  }

  private mergeDetachedCardWindowState(detachedCard: Card, currentCard: Card): Card {
    const nextCard = this.mergeConsoleOwnedCard(detachedCard, currentCard);
    if ((currentCard.placement ?? 'slot') !== 'slot') return nextCard;

    const { detachedPosition: _detachedPosition, ...cardWithoutDetachedPosition } = nextCard;
    return {
      ...cardWithoutDetachedPosition,
      placement: 'slot',
      sortOrder: currentCard.sortOrder
    };
  }

  private mergeBoardState(state: NoteHelperState, current: NoteHelperState, cardId: string): NoteHelperState {
    const nextCard = state.cards.find((card) => card.id === cardId);
    const hasCurrentCard = current.cards.some((card) => card.id === cardId);
    const cards = nextCard
      ? hasCurrentCard
        ? current.cards.map((card) =>
            card.id === cardId
              ? {
                  ...card,
                  currentNodeId: nextCard.currentNodeId,
                  currentStageBlockId: nextCard.currentStageBlockId ?? null,
                  updatedAt: nextCard.updatedAt,
                  sync: nextCard.sync
                }
              : card
          )
        : [...current.cards, nextCard]
      : current.cards;

    return {
      ...current,
      cards,
      nodes: this.replaceRowsForCard(current.nodes, state.nodes, cardId),
      edges: this.replaceRowsForCard(current.edges, state.edges, cardId),
      boardScenes: this.replaceRowsForCard(current.boardScenes ?? [], state.boardScenes ?? [], cardId),
      stageBlocks: this.replaceRowsForCard(current.stageBlocks ?? [], state.stageBlocks ?? [], cardId)
    };
  }

  private mergeConsoleOwnedCard(card: Card, currentCard: Card | undefined): Card {
    if (!currentCard) return card;
    return {
      ...card,
      currentNodeId: currentCard.currentNodeId,
      currentStageBlockId: currentCard.currentStageBlockId ?? null
    };
  }

  private replaceRowsForCard<T extends BoardNode | BoardEdge | BoardScene | StageCardBlock>(
    currentRows: T[],
    nextRows: T[],
    cardId: string
  ): T[] {
    return [...currentRows.filter((row) => row.cardId !== cardId), ...nextRows.filter((row) => row.cardId === cardId)];
  }

  async getStateRevision(): Promise<string | null> {
    await this.ensureSchema();
    return this.readValue(revisionKey);
  }

  async appendOutbox(item: OutboxItem): Promise<void> {
    const items = await this.listOutbox();
    await this.writeValue(outboxKey, JSON.stringify([...items, item]));
  }

  async listOutbox(): Promise<OutboxItem[]> {
    await this.ensureSchema();
    const raw = await this.readValue(outboxKey);
    return parseJson<OutboxItem[]>(raw, []);
  }

  async removeOutbox(ids: string[]): Promise<void> {
    const idSet = new Set(ids);
    const items = await this.listOutbox();
    await this.writeValue(outboxKey, JSON.stringify(items.filter((item) => !idSet.has(item.id))));
  }

  async getSyncCursor(): Promise<string | null> {
    await this.ensureSchema();
    return this.readValue(cursorKey);
  }

  async setSyncCursor(cursor: string): Promise<void> {
    await this.writeValue(cursorKey, cursor);
  }

  private async ensureSchema(): Promise<void> {
    const db = await this.databasePromise;
    await db.execute(
      'CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL)'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL)'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS nodes (id TEXT PRIMARY KEY NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL)'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS edges (id TEXT PRIMARY KEY NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL)'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS stage_blocks (id TEXT PRIMARY KEY NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL)'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS board_scenes (card_id TEXT PRIMARY KEY NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, pan_x REAL, pan_y REAL, zoom REAL, fallback_scene_json TEXT NOT NULL, updated_at TEXT NOT NULL)'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS scene_notes (card_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(card_id, id))'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS scene_texts (card_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(card_id, id))'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS scene_strokes (card_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(card_id, id))'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS scene_arrows (card_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(card_id, id))'
    );
    await db.execute(
      'CREATE TABLE IF NOT EXISTS scene_history (card_id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(card_id, position))'
    );
  }

  private async loadLegacyState(): Promise<NoteHelperState | null> {
    const raw = await this.readValue(stateKey);
    return raw ? (JSON.parse(raw) as NoteHelperState) : null;
  }

  private async hasStructuredData(): Promise<boolean> {
    const cards = await this.readEntityTable<unknown>('cards');
    const nodes = await this.readEntityTable<unknown>('nodes');
    const edges = await this.readEntityTable<unknown>('edges');
    const stageBlocks = await this.readEntityTable<unknown>('stage_blocks');
    const boardScenes = await this.readBoardSceneRows();
    return cards.length + nodes.length + edges.length + stageBlocks.length + boardScenes.length > 0;
  }

  private async syncStructuredState(state: NoteHelperState): Promise<void> {
    await this.syncEntityTable('cards', state.cards);
    await this.syncEntityTable('nodes', state.nodes);
    await this.syncEntityTable('edges', state.edges);
    await this.syncEntityTable('stage_blocks', state.stageBlocks ?? []);
    await this.syncBoardScenes(state.boardScenes ?? []);
  }

  private async writeEntityTable<T extends { id: string; updatedAt?: string }>(table: EntityTable, rows: T[]): Promise<void> {
    const db = await this.databasePromise;
    for (const [index, row] of rows.entries()) {
      await db.execute(
        `INSERT INTO ${table} (id, position, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET position = excluded.position, data = excluded.data, updated_at = excluded.updated_at`,
        [row.id, index, JSON.stringify(row), row.updatedAt ?? new Date().toISOString()]
      );
    }
  }

  private async syncEntityTable<T extends { id: string; updatedAt?: string }>(table: EntityTable, rows: T[]): Promise<void> {
    const db = await this.databasePromise;
    await this.writeEntityTable(table, rows);
    const nextIds = new Set(rows.map((row) => row.id));
    const existingIds = await this.readEntityIds(table);
    for (const id of existingIds) {
      if (!nextIds.has(id)) await db.execute(`DELETE FROM ${table} WHERE id = ?`, [id]);
    }
  }

  private async readEntityIds(table: EntityTable): Promise<string[]> {
    const db = await this.databasePromise;
    const rows = await db.select<{ id: string }>(`SELECT id FROM ${table}`);
    return rows.map((row) => row.id);
  }

  private async readEntityTable<T>(table: EntityTable): Promise<T[]> {
    const db = await this.databasePromise;
    const rows = await db.select<{ data: string }>(`SELECT data FROM ${table} ORDER BY position`);
    return rows.map((row) => JSON.parse(row.data) as T);
  }

  private async writeBoardScenes(boardScenes: BoardScene[]): Promise<void> {
    const db = await this.databasePromise;
    for (const [index, scene] of boardScenes.entries()) {
      const sceneJson = scene.sceneJson;
      await db.execute(
        'INSERT INTO board_scenes (card_id, position, data, pan_x, pan_y, zoom, fallback_scene_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(card_id) DO UPDATE SET position = excluded.position, data = excluded.data, pan_x = excluded.pan_x, pan_y = excluded.pan_y, zoom = excluded.zoom, fallback_scene_json = excluded.fallback_scene_json, updated_at = excluded.updated_at',
        [
          scene.cardId,
          index,
          JSON.stringify({ cardId: scene.cardId, updatedAt: scene.updatedAt, sync: scene.sync }),
          readPanCoordinate(sceneJson, 0),
          readPanCoordinate(sceneJson, 1),
          isRecord(sceneJson) && typeof sceneJson.zoom === 'number' ? sceneJson.zoom : null,
          JSON.stringify(sceneBaseJson(sceneJson)),
          scene.updatedAt
        ]
      );

      await this.syncSceneElementTable(scene.cardId, 'scene_notes', readArray(sceneJson, 'notes'), scene.updatedAt);
      await this.syncSceneElementTable(scene.cardId, 'scene_texts', readArray(sceneJson, 'texts'), scene.updatedAt);
      await this.syncSceneElementTable(scene.cardId, 'scene_strokes', readArray(sceneJson, 'strokes'), scene.updatedAt);
      await this.syncSceneElementTable(scene.cardId, 'scene_arrows', readArray(sceneJson, 'arrows'), scene.updatedAt);
      await this.syncSceneHistory(scene.cardId, readArray(sceneJson, 'history'), scene.updatedAt);
    }
  }

  private async syncBoardScenes(boardScenes: BoardScene[]): Promise<void> {
    const db = await this.databasePromise;
    await this.writeBoardScenes(boardScenes);
    const nextCardIds = new Set(boardScenes.map((scene) => scene.cardId));
    const existingCardIds = await this.readBoardSceneCardIds();
    for (const cardId of existingCardIds) {
      if (!nextCardIds.has(cardId)) {
        await db.execute('DELETE FROM board_scenes WHERE card_id = ?', [cardId]);
        for (const table of sceneElementTables) {
          await db.execute(`DELETE FROM ${table} WHERE card_id = ?`, [cardId]);
        }
        await db.execute('DELETE FROM scene_history WHERE card_id = ?', [cardId]);
      }
    }
  }

  private async readBoardSceneCardIds(): Promise<string[]> {
    const db = await this.databasePromise;
    const rows = await db.select<{ card_id: string }>('SELECT card_id FROM board_scenes');
    return rows.map((row) => row.card_id);
  }

  private async writeSceneElementTable(
    cardId: string,
    table: SceneElementTable,
    rows: unknown[],
    updatedAt: string
  ): Promise<void> {
    const db = await this.databasePromise;
    for (const [index, row] of rows.entries()) {
      const id = this.sceneElementIdFor(table, row, index);
      await db.execute(
        `INSERT INTO ${table} (card_id, id, position, data, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(card_id, id) DO UPDATE SET position = excluded.position, data = excluded.data, updated_at = excluded.updated_at`,
        [cardId, id, index, JSON.stringify(row), updatedAt]
      );
    }
  }

  private async syncSceneElementTable(
    cardId: string,
    table: SceneElementTable,
    rows: unknown[],
    updatedAt: string
  ): Promise<void> {
    const db = await this.databasePromise;
    await this.writeSceneElementTable(cardId, table, rows, updatedAt);
    const nextIds = new Set(rows.map((row, index) => this.sceneElementIdFor(table, row, index)));
    const existingIds = await this.readSceneElementIds(cardId, table);
    for (const id of existingIds) {
      if (!nextIds.has(id)) await db.execute(`DELETE FROM ${table} WHERE card_id = ? AND id = ?`, [cardId, id]);
    }
  }

  private sceneElementIdFor(table: SceneElementTable, row: unknown, index: number): string {
    return isRecord(row) && typeof row.id === 'string' ? row.id : `${table}_${index}`;
  }

  private async readSceneElementIds(cardId: string, table: SceneElementTable): Promise<string[]> {
    const db = await this.databasePromise;
    const rows = await db.select<{ id: string }>(`SELECT id FROM ${table} WHERE card_id = ?`, [cardId]);
    return rows.map((row) => row.id);
  }

  private async writeSceneHistory(cardId: string, history: unknown[], updatedAt: string): Promise<void> {
    const db = await this.databasePromise;
    for (const [index, item] of history.entries()) {
      await db.execute(
        'INSERT INTO scene_history (card_id, position, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(card_id, position) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
        [cardId, index, JSON.stringify(item), updatedAt]
      );
    }
  }

  private async syncSceneHistory(cardId: string, history: unknown[], updatedAt: string): Promise<void> {
    const db = await this.databasePromise;
    await this.writeSceneHistory(cardId, history, updatedAt);
    const nextPositions = new Set(history.map((_, index) => index));
    const existingPositions = await this.readSceneHistoryPositions(cardId);
    for (const position of existingPositions) {
      if (!nextPositions.has(position)) {
        await db.execute('DELETE FROM scene_history WHERE card_id = ? AND position = ?', [cardId, position]);
      }
    }
  }

  private async readSceneHistoryPositions(cardId: string): Promise<number[]> {
    const db = await this.databasePromise;
    const rows = await db.select<{ position: number }>('SELECT position FROM scene_history WHERE card_id = ?', [cardId]);
    return rows.map((row) => row.position);
  }

  private async readBoardSceneRows(): Promise<BoardSceneRow[]> {
    const db = await this.databasePromise;
    return db.select<BoardSceneRow>(
      'SELECT card_id, data, pan_x, pan_y, zoom, fallback_scene_json FROM board_scenes ORDER BY position'
    );
  }

  private async readBoardScenes(): Promise<BoardScene[]> {
    const rows = await this.readBoardSceneRows();
    const scenes: BoardScene[] = [];
    for (const row of rows) {
      const sceneMeta = parseJson<Omit<BoardScene, 'sceneJson'>>(row.data, {
        cardId: row.card_id,
        updatedAt: '',
        sync: { deviceId: null, revision: 1, updatedAt: '', deletedAt: null }
      });
      const fallbackSceneJson = parseJson<unknown>(row.fallback_scene_json, {});
      const notes = await this.readSceneChildRows(row.card_id, 'scene_notes');
      const texts = await this.readSceneChildRows(row.card_id, 'scene_texts');
      const strokes = await this.readSceneChildRows(row.card_id, 'scene_strokes');
      const arrows = await this.readSceneChildRows(row.card_id, 'scene_arrows');
      const history = await this.readSceneHistory(row.card_id);
      const hasStructuredSceneChildren =
        notes.length + texts.length + strokes.length + arrows.length + history.length > 0;
      const sceneJson =
        hasFreeformSceneShape(fallbackSceneJson) || hasStructuredSceneChildren
          ? {
              ...(isRecord(fallbackSceneJson) ? fallbackSceneJson : {}),
              notes,
              texts,
              strokes,
              arrows,
              history,
              pan:
                typeof row.pan_x === 'number' && typeof row.pan_y === 'number'
                  ? [row.pan_x, row.pan_y]
                  : isRecord(fallbackSceneJson) && Array.isArray(fallbackSceneJson.pan)
                    ? fallbackSceneJson.pan
                    : [0, 0],
              zoom:
                typeof row.zoom === 'number'
                  ? row.zoom
                  : isRecord(fallbackSceneJson) && typeof fallbackSceneJson.zoom === 'number'
                    ? fallbackSceneJson.zoom
                    : 1
            }
          : fallbackSceneJson;
      scenes.push({ ...sceneMeta, cardId: row.card_id, sceneJson });
    }
    return scenes;
  }

  private async readSceneChildRows(cardId: string, table: SceneElementTable): Promise<unknown[]> {
    const db = await this.databasePromise;
    const rows = await db.select<{ data: string }>(`SELECT data FROM ${table} WHERE card_id = ? ORDER BY position`, [
      cardId
    ]);
    return rows.map((row) => JSON.parse(row.data) as unknown);
  }

  private async readSceneHistory(cardId: string): Promise<unknown[]> {
    const db = await this.databasePromise;
    const rows = await db.select<{ data: string }>('SELECT data FROM scene_history WHERE card_id = ? ORDER BY position', [
      cardId
    ]);
    return rows.map((row) => JSON.parse(row.data) as unknown);
  }

  private async readValue(key: string): Promise<string | null> {
    const db = await this.databasePromise;
    const rows = await db.select<{ value: string }>('SELECT value FROM kv_store WHERE key = ?', [key]);
    return rows[0]?.value ?? null;
  }

  private async writeValue(key: string, value: string): Promise<void> {
    await this.ensureSchema();
    await this.writeValueWithoutSchemaCheck(key, value);
  }

  private async writeValueWithoutSchemaCheck(key: string, value: string): Promise<void> {
    const db = await this.databasePromise;
    await db.execute(
      'INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      [key, value, new Date().toISOString()]
    );
  }

  private async deleteValue(key: string): Promise<void> {
    const db = await this.databasePromise;
    await db.execute('DELETE FROM kv_store WHERE key = ?', [key]);
  }
}
