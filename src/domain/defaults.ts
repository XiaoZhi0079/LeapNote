import type { NoteHelperState, WindowState } from './types';

export const createInitialState = (): NoteHelperState => ({
  cards: [],
  nodes: [],
  edges: [],
  boardScenes: [],
  stageBlocks: []
});

export const defaultConsoleWindow: WindowState = {
  isOpen: true,
  isAlwaysOnTop: false,
  x: null,
  y: null,
  width: 320,
  height: 460,
  zoom: 1
};

export const defaultDetachedCardWindow: WindowState = {
  isOpen: false,
  isAlwaysOnTop: true,
  x: null,
  y: null,
  width: 292,
  height: 54,
  zoom: 1
};

export const defaultBoardWindow: WindowState = {
  isOpen: false,
  isAlwaysOnTop: false,
  x: null,
  y: null,
  width: 800,
  height: 600,
  zoom: 1
};
