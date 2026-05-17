import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createInitialState } from '../domain/defaults';
import { createId } from '../domain/ids';
import { BrowserLocalRepository } from '../domain/localSqliteRepository';
import {
  createCard,
  createEdge,
  createNode,
  detachCard,
  deleteEdge,
  deleteNode,
  dockCardAt,
  markCurrentNode,
  moveCardToTrash,
  permanentlyDeleteAllTrashedCards,
  permanentlyDeleteTrashedCard,
  permanentlyDeleteTrashedCards,
  restoreAllTrashedCards,
  restoreCard,
  updateCard,
  updateEdge,
  updateNode
} from '../domain/mutations';
import type { ColorStatus } from '../domain/types';
import type { NoteHelperRepository } from '../domain/repository';
import { TauriSqliteRepository } from '../domain/tauriSqliteRepository';
import type { NoteHelperState } from '../domain/types';

type StoreContextValue = {
  state: NoteHelperState;
  createCardAction(title: string, goal: string): string;
  updateCardAction(cardId: string, title: string, goal: string, colorStatus?: ColorStatus): void;
  detachCardAction(cardId: string): void;
  dockCardAtAction(cardId: string, insertIndex: number): void;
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
};

const StoreContext = createContext<StoreContextValue | null>(null);
const hasTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const repositoryPromise: Promise<NoteHelperRepository> = hasTauri()
  ? TauriSqliteRepository.create()
  : Promise.resolve(new BrowserLocalRepository());

const now = () => new Date().toISOString();

export const NoteHelperStoreProvider = ({ children }: { children: React.ReactNode }) => {
  const [state, setState] = useState<NoteHelperState>(() => createInitialState());
  const hasLoadedRef = useRef(false);
  const skipNextSaveRef = useRef(false);

  useEffect(() => {
    void repositoryPromise
      .then((repository) => repository.loadState())
      .then((loadedState) => {
        skipNextSaveRef.current = true;
        hasLoadedRef.current = true;
        setState(loadedState);
      });
  }, []);

  useEffect(() => {
    if (!hasLoadedRef.current) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    void repositoryPromise.then((repository) => repository.saveState(state));
  }, [state]);

  useEffect(() => {
    let lastRevision: string | null = null;
    let isMounted = true;

    const refreshIfChanged = async () => {
      const repository = await repositoryPromise;
      const revision = await repository.getStateRevision();
      if (!isMounted) return;
      if (revision && revision !== lastRevision) {
        lastRevision = revision;
        skipNextSaveRef.current = true;
        setState(await repository.loadState());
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

  const value = useMemo<StoreContextValue>(
    () => ({
      state,
      createCardAction(title, goal) {
        const id = createId('card');
        setState((current) => createCard(current, { id, title, goal, now: now() }));
        return id;
      },
      updateCardAction(cardId, title, goal, colorStatus) {
        setState((current) => updateCard(current, cardId, { title, goal, colorStatus, now: now() }));
      },
      detachCardAction(cardId) {
        setState((current) => detachCard(current, cardId, now()));
      },
      dockCardAtAction(cardId, insertIndex) {
        setState((current) => dockCardAt(current, cardId, insertIndex, now()));
      },
      trashCardAction(cardId) {
        setState((current) => moveCardToTrash(current, cardId, now()));
      },
      restoreCardAction(cardId) {
        setState((current) => restoreCard(current, cardId, now()));
      },
      restoreAllTrashedCardsAction() {
        setState((current) => restoreAllTrashedCards(current, now()));
      },
      permanentlyDeleteTrashedCardAction(cardId) {
        setState((current) => permanentlyDeleteTrashedCard(current, cardId));
      },
      permanentlyDeleteAllTrashedCardsAction() {
        setState((current) => permanentlyDeleteAllTrashedCards(current));
      },
      permanentlyDeleteExpiredAction() {
        setState((current) => permanentlyDeleteTrashedCards(current, now()));
      },
      createNodeAction(cardId, text = '新节点', x = 120, y = 120) {
        const id = createId('node');
        setState((current) => createNode(current, { id, cardId, text, x, y, now: now() }));
        return id;
      },
      updateNodeAction(nodeId, text, x, y, colorStatus) {
        setState((current) => updateNode(current, nodeId, { text, x, y, colorStatus, now: now() }));
      },
      deleteNodeAction(nodeId) {
        setState((current) => deleteNode(current, nodeId, now()));
      },
      createEdgeAction(cardId, sourceNodeId, targetNodeId, label = '下一步') {
        const id = createId('edge');
        setState((current) => createEdge(current, { id, cardId, sourceNodeId, targetNodeId, label, now: now() }));
        return id;
      },
      updateEdgeAction(edgeId, label, colorStatus) {
        setState((current) => updateEdge(current, edgeId, { label, colorStatus, now: now() }));
      },
      deleteEdgeAction(edgeId) {
        setState((current) => deleteEdge(current, edgeId));
      },
      markCurrentNodeAction(cardId, nodeId) {
        setState((current) => markCurrentNode(current, cardId, nodeId, now()));
      }
    }),
    [state]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
};

export const useNoteHelperStore = (): StoreContextValue => {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useNoteHelperStore must be used inside NoteHelperStoreProvider');
  return value;
};
