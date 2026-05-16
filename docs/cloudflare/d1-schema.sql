-- NoteHelper D1 Schema

CREATE TABLE IF NOT EXISTS sync_spaces (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  sync_space_id TEXT NOT NULL,
  name TEXT,
  created_at TEXT NOT NULL,
  last_sync_at TEXT,
  FOREIGN KEY (sync_space_id) REFERENCES sync_spaces(id)
);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  sync_space_id TEXT NOT NULL,
  title TEXT NOT NULL,
  goal TEXT NOT NULL,
  status TEXT NOT NULL,
  color_status TEXT NOT NULL,
  current_node_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  device_id TEXT,
  revision INTEGER NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (sync_space_id) REFERENCES sync_spaces(id)
);

CREATE TABLE IF NOT EXISTS board_nodes (
  id TEXT PRIMARY KEY,
  sync_space_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  text TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  color_status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  device_id TEXT,
  revision INTEGER NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (sync_space_id) REFERENCES sync_spaces(id),
  FOREIGN KEY (card_id) REFERENCES cards(id)
);

CREATE TABLE IF NOT EXISTS board_edges (
  id TEXT PRIMARY KEY,
  sync_space_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  source_node_id TEXT NOT NULL,
  target_node_id TEXT NOT NULL,
  label TEXT NOT NULL,
  color_status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  device_id TEXT,
  revision INTEGER NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (sync_space_id) REFERENCES sync_spaces(id),
  FOREIGN KEY (card_id) REFERENCES cards(id)
);

CREATE TABLE IF NOT EXISTS sync_events (
  id TEXT PRIMARY KEY,
  sync_space_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload TEXT NOT NULL,
  revision INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (sync_space_id) REFERENCES sync_spaces(id)
);

-- Indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_cards_sync_space ON cards(sync_space_id);
CREATE INDEX IF NOT EXISTS idx_cards_deleted_at ON cards(deleted_at);
CREATE INDEX IF NOT EXISTS idx_board_nodes_card ON board_nodes(card_id);
CREATE INDEX IF NOT EXISTS idx_board_nodes_sync_space ON board_nodes(sync_space_id);
CREATE INDEX IF NOT EXISTS idx_board_edges_card ON board_edges(card_id);
CREATE INDEX IF NOT EXISTS idx_board_edges_sync_space ON board_edges(sync_space_id);
CREATE INDEX IF NOT EXISTS idx_sync_events_space ON sync_events(sync_space_id);
CREATE INDEX IF NOT EXISTS idx_sync_events_revision ON sync_events(sync_space_id, revision);
CREATE INDEX IF NOT EXISTS idx_devices_sync_space ON devices(sync_space_id);
