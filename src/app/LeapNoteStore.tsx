import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createInitialState } from '../domain/defaults';
import { createId } from '../domain/ids';
import { BrowserLocalRepository } from '../domain/localSqliteRepository';
import {
  createCard,
  createEdge,
  createNode,
  createStageCardBlock,
  completeCard,
  detachCard,
  deleteEdge,
  deleteNode,
  deleteStageCardBlock,
  dockCardAt,
  hasBoardSceneHistoryRequiringNormalization,
  markCurrentNode,
  markCurrentStageBlock,
  moveCardToTrash,
  normalizeDetachedCardVisibility,
  normalizeLeapNoteState,
  permanentlyDeleteAllTrashedCards,
  permanentlyDeleteTrashedCard,
  permanentlyDeleteTrashedCards,
  redetachCard,
  restoreAllTrashedCards,
  restoreBoardSnapshot,
  restoreCard,
  restoreCompletedCard,
  saveBoardScene,
  updateCard,
  updateDetachedCardPosition,
  updateEdge,
  updateNode,
  updateStageCardBlock
} from '../domain/mutations';
import type { ColorStatus, DetachedPosition } from '../domain/types';
import type { LeapNoteRepository, SaveStateOptions } from '../domain/repository';
import { TauriSqliteRepository } from '../domain/tauriSqliteRepository';
import type { LeapNoteState } from '../domain/types';
import { parseWindowRoute } from './routeWindow';
import { confirmCurrentWindowReadyForExit, onAppBeforeExit } from './windowBridge';

type StoreContextValue = {
  state: LeapNoteState;
  isLoaded: boolean;
  flushStateAction(): Promise<void>;
  createCardAction(title: string, goal: string): string;
  updateCardAction(cardId: string, title: string, goal: string, colorStatus?: ColorStatus): void;
  detachCardAction(cardId: string, detachedPosition?: DetachedPosition): void;
  updateDetachedCardPositionAction(cardId: string, detachedPosition: DetachedPosition): void;
  redetachCardAction(cardId: string, detachedPosition: DetachedPosition): void;
  dockCardAtAction(cardId: string, insertIndex: number): void;
  completeCardAction(cardId: string): void;
  restoreCompletedCardAction(cardId: string): void;
  trashCardAction(cardId: string): void;
  restoreCardAction(cardId: string): void;
  restoreAllTrashedCardsAction(): void;
  permanentlyDeleteTrashedCardAction(cardId: string): void;
  permanentlyDeleteAllTrashedCardsAction(): void;
  permanentlyDeleteExpiredAction(): void;
  createNodeAction(cardId: string, text?: string, x?: number, y?: number): string;
  updateNodeAction(nodeId: string, text: string, x?: number, y?: number, colorStatus?: ColorStatus): void;
  deleteNodeAction(nodeId: string): void;
  createEdgeAction(cardId: string, sourceNodeId: string, targetNodeId: string, label?: string): string;
  updateEdgeAction(edgeId: string, label: string, colorStatus?: ColorStatus): void;
  deleteEdgeAction(edgeId: string): void;
  markCurrentNodeAction(cardId: string, nodeId: string): void;
  createStageCardBlockAction(cardId: string, title: string, x: number, y: number): string;
  updateStageCardBlockAction(
    stageBlockId: string,
    input: { title?: string; note?: string; x?: number; y?: number; colorStatus?: ColorStatus }
  ): void;
  deleteStageCardBlockAction(stageBlockId: string): void;
  markCurrentStageBlockAction(cardId: string, stageBlockId: string): void;
  saveBoardSceneAction(cardId: string, sceneJson: unknown): void;
  restoreBoardSnapshotAction(
    cardId: string,
    input: { stageBlocks: LeapNoteState['stageBlocks']; currentStageBlockId: string | null; sceneJson: unknown }
  ): void;
};

const StoreContext = createContext<StoreContextValue | null>(null);
const hasTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const repositoryPromise: Promise<LeapNoteRepository> = hasTauri()
  ? TauriSqliteRepository.create()
  : Promise.resolve(new BrowserLocalRepository());

const now = () => new Date().toISOString();
const statesMatch = (left: LeapNoteState, right: LeapNoteState) => JSON.stringify(left) === JSON.stringify(right);
const normalizeLoadedState = (loadedState: LeapNoteState) =>
  hasTauri() ? normalizeDetachedCardVisibility(normalizeLeapNoteState(loadedState)) : normalizeLeapNoteState(loadedState);
export const shouldSkipSaveAfterNormalize = (
  loadedState: LeapNoteState,
  nextState: LeapNoteState,
  compareStates: (left: LeapNoteState, right: LeapNoteState) => boolean = statesMatch
): boolean => {
  if (hasBoardSceneHistoryRequiringNormalization(loadedState)) return false;
  return compareStates(loadedState, nextState);
};

export const getSaveStateOptionsForSearch = (search: string): SaveStateOptions => {
  const route = parseWindowRoute(search);
  if (route.kind === 'board') return { scope: { kind: 'board', cardId: route.cardId } };
  if (route.kind === 'detached-card') return { scope: { kind: 'detached-card', cardId: route.cardId } };
  return { scope: 'console' };
};

export const shouldPollSharedRepository = (search: string): boolean => parseWindowRoute(search).kind !== 'board';

export const readRevisionAfterPendingSave = async (
  pendingSave: Promise<void>,
  getRevision: () => Promise<string | null>
): Promise<string | null> => {
  await pendingSave.catch(() => undefined);
  return getRevision();
};

export const LeapNoteStoreProvider = ({ children }: { children: React.ReactNode }) => {
  const [state, setState] = useState<LeapNoteState>(() => createInitialState());
  const [isLoaded, setIsLoaded] = useState(false);
  const stateRef = useRef(state);
  const hasLoadedRef = useRef(false);
  const skipNextSaveRef = useRef(false);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    void repositoryPromise
      .then((repository) => repository.loadState())
      .then((loadedState) => {
        const nextState = normalizeLoadedState(loadedState);
        skipNextSaveRef.current = shouldSkipSaveAfterNormalize(loadedState, nextState);
        hasLoadedRef.current = true;
        stateRef.current = nextState;
        setState(nextState);
        setIsLoaded(true);
      });
  }, []);

  useEffect(() => {
    if (!hasLoadedRef.current) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    void enqueueSave(state).catch(() => undefined);
  }, [state]);

  useEffect(() => {
    if (!shouldPollSharedRepository(window.location.search)) return;
    let lastRevision: string | null = null;
    let isMounted = true;

    const refreshIfChanged = async () => {
      const repository = await repositoryPromise;
      const revision = await readRevisionAfterPendingSave(saveQueueRef.current, () => repository.getStateRevision());
      if (!isMounted) return;
      if (revision && revision !== lastRevision) {
        lastRevision = revision;
        skipNextSaveRef.current = true;
        const loadedState = await repository.loadState();
        const nextState = normalizeLoadedState(loadedState);
        skipNextSaveRef.current = shouldSkipSaveAfterNormalize(loadedState, nextState);
        stateRef.current = nextState;
        setState(nextState);
      }
    };

    const interval = window.setInterval(() => {
      void refreshIfChanged();
    }, 1200);
    const onStorage = () => {
      void refreshIfChanged();
    };

    window.addEventListener('storage', onStorage);
    void refreshIfChanged();

    return () => {
      isMounted = false;
      window.clearInterval(interval);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    let removeExitListener: (() => void) | null = null;

    void onAppBeforeExit(async () => {
      if (!hasLoadedRef.current) {
        await confirmCurrentWindowReadyForExit();
        return;
      }

      try {
        await enqueueSave(stateRef.current);
      } catch {
        return;
      }

      await confirmCurrentWindowReadyForExit();
    }).then((removeListener) => {
      if (isMounted) removeExitListener = removeListener;
      else removeListener();
    });

    return () => {
      isMounted = false;
      removeExitListener?.();
    };
  }, []);

  const updateStoreState = (recipe: (current: LeapNoteState) => LeapNoteState) => {
    const nextState = recipe(stateRef.current);
    stateRef.current = nextState;
    setState(nextState);
  };

  const enqueueSave = (stateToSave: LeapNoteState): Promise<void> => {
    const saveOperation = saveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        const repository = await repositoryPromise;
        await repository.saveState(stateToSave, getSaveStateOptionsForSearch(window.location.search));
      });
    saveQueueRef.current = saveOperation.catch(() => undefined);
    return saveOperation;
  };

  const value = useMemo<StoreContextValue>(
    () => ({
      state,
      isLoaded,
      async flushStateAction() {
        if (!hasLoadedRef.current) return;
        await enqueueSave(stateRef.current);
      },
      createCardAction(title, goal) {
        const id = createId('card');
        updateStoreState((current) => createCard(current, { id, title, goal, now: now() }));
        return id;
      },
      updateCardAction(cardId, title, goal, colorStatus) {
        updateStoreState((current) => updateCard(current, cardId, { title, goal, colorStatus, now: now() }));
      },
      detachCardAction(cardId, detachedPosition) {
        updateStoreState((current) => detachCard(current, cardId, now(), detachedPosition));
      },
      updateDetachedCardPositionAction(cardId, detachedPosition) {
        updateStoreState((current) => updateDetachedCardPosition(current, cardId, detachedPosition, now()));
      },
      redetachCardAction(cardId, detachedPosition) {
        updateStoreState((current) => redetachCard(current, cardId, detachedPosition, now()));
      },
      dockCardAtAction(cardId, insertIndex) {
        updateStoreState((current) => dockCardAt(current, cardId, insertIndex, now()));
      },
      completeCardAction(cardId) {
        updateStoreState((current) => completeCard(current, cardId, now()));
      },
      restoreCompletedCardAction(cardId) {
        updateStoreState((current) => restoreCompletedCard(current, cardId, now()));
      },
      trashCardAction(cardId) {
        updateStoreState((current) => moveCardToTrash(current, cardId, now()));
      },
      restoreCardAction(cardId) {
        updateStoreState((current) => restoreCard(current, cardId, now()));
      },
      restoreAllTrashedCardsAction() {
        updateStoreState((current) => restoreAllTrashedCards(current, now()));
      },
      permanentlyDeleteTrashedCardAction(cardId) {
        updateStoreState((current) => permanentlyDeleteTrashedCard(current, cardId));
      },
      permanentlyDeleteAllTrashedCardsAction() {
        updateStoreState((current) => permanentlyDeleteAllTrashedCards(current));
      },
      permanentlyDeleteExpiredAction() {
        updateStoreState((current) => permanentlyDeleteTrashedCards(current, now()));
      },
      createNodeAction(cardId, text = '新节点', x = 120, y = 120) {
        const id = createId('node');
        updateStoreState((current) => createNode(current, { id, cardId, text, x, y, now: now() }));
        return id;
      },
      updateNodeAction(nodeId, text, x, y, colorStatus) {
        updateStoreState((current) => updateNode(current, nodeId, { text, x, y, colorStatus, now: now() }));
      },
      deleteNodeAction(nodeId) {
        updateStoreState((current) => deleteNode(current, nodeId, now()));
      },
      createEdgeAction(cardId, sourceNodeId, targetNodeId, label = '下一步') {
        const id = createId('edge');
        updateStoreState((current) => createEdge(current, { id, cardId, sourceNodeId, targetNodeId, label, now: now() }));
        return id;
      },
      updateEdgeAction(edgeId, label, colorStatus) {
        updateStoreState((current) => updateEdge(current, edgeId, { label, colorStatus, now: now() }));
      },
      deleteEdgeAction(edgeId) {
        updateStoreState((current) => deleteEdge(current, edgeId));
      },
      markCurrentNodeAction(cardId, nodeId) {
        updateStoreState((current) => markCurrentNode(current, cardId, nodeId, now()));
      },
      createStageCardBlockAction(cardId, title, x, y) {
        const id = createId('stage');
        const sceneElementId = createId('stage_element');
        updateStoreState((current) =>
          createStageCardBlock(current, {
            id,
            cardId,
            sceneElementId,
            title,
            x,
            y,
            now: now()
          })
        );
        return id;
      },
      updateStageCardBlockAction(stageBlockId, input) {
        updateStoreState((current) => updateStageCardBlock(current, stageBlockId, { ...input, now: now() }));
      },
      deleteStageCardBlockAction(stageBlockId) {
        updateStoreState((current) => deleteStageCardBlock(current, stageBlockId, now()));
      },
      markCurrentStageBlockAction(cardId, stageBlockId) {
        updateStoreState((current) => markCurrentStageBlock(current, cardId, stageBlockId, now()));
      },
      saveBoardSceneAction(cardId, sceneJson) {
        updateStoreState((current) => saveBoardScene(current, cardId, sceneJson, now()));
      },
      restoreBoardSnapshotAction(cardId, input) {
        updateStoreState((current) =>
          restoreBoardSnapshot(current, {
            cardId,
            stageBlocks: input.stageBlocks ?? [],
            currentStageBlockId: input.currentStageBlockId,
            sceneJson: input.sceneJson,
            now: now()
          })
        );
      }
    }),
    [isLoaded, state]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
};

export const useLeapNoteStore = (): StoreContextValue => {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useLeapNoteStore must be used inside LeapNoteStoreProvider');
  return value;
};
