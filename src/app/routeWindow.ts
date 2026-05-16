export type WindowRoute =
  | { kind: 'console'; cardId: null }
  | { kind: 'detached-card'; cardId: string }
  | { kind: 'board'; cardId: string };

export const parseWindowRoute = (search: string): WindowRoute => {
  const params = new URLSearchParams(search);
  const windowName = params.get('window');
  const cardId = params.get('cardId');

  if (windowName === 'detached-card' && cardId) {
    return { kind: 'detached-card', cardId };
  }

  if (windowName === 'board' && cardId) {
    return { kind: 'board', cardId };
  }

  return { kind: 'console', cardId: null };
};
