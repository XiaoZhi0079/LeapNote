export type CardStatus = 'active' | 'paused' | 'completed';
export type ColorStatus = 'default' | 'pending' | 'active' | 'done' | 'blocked';
export type CardPlacement = 'slot' | 'detached';

export type SyncMeta = {
  deviceId: string | null;
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
};

export type WindowState = {
  isOpen: boolean;
  isAlwaysOnTop: boolean;
  x: number | null;
  y: number | null;
  width: number;
  height: number;
  zoom: number;
};

export type Card = {
  id: string;
  title: string;
  goal: string;
  status: CardStatus;
  colorStatus: ColorStatus;
  placement?: CardPlacement;
  sortOrder: number;
  currentNodeId: string | null;
  createdAt: string;
  updatedAt: string;
  sync: SyncMeta;
};

export type BoardNode = {
  id: string;
  cardId: string;
  text: string;
  x: number;
  y: number;
  colorStatus: ColorStatus;
  createdAt: string;
  updatedAt: string;
  sync: SyncMeta;
};

export type BoardEdge = {
  id: string;
  cardId: string;
  sourceNodeId: string;
  targetNodeId: string;
  label: string;
  colorStatus: ColorStatus;
  createdAt: string;
  updatedAt: string;
  sync: SyncMeta;
};

export type NoteHelperState = {
  cards: Card[];
  nodes: BoardNode[];
  edges: BoardEdge[];
};
