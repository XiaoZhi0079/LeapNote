export type FlushState = () => Promise<void>;
export type OpenBoardWindow = (cardId: string) => Promise<void>;

export const openBoardAfterStateFlush = async (
  cardId: string,
  flushState: FlushState,
  openBoard: OpenBoardWindow
): Promise<void> => {
  await flushState();
  await openBoard(cardId);
};
