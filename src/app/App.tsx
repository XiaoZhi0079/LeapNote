import { useEffect, useState } from 'react';
import { BoardWindow } from '../components/board/BoardWindow';
import { ConsoleWindow } from '../components/console/ConsoleWindow';
import { DetachedCardWindow } from '../components/detached-card/DetachedCardWindow';
import { parseWindowRoute, type WindowRoute } from './routeWindow';

export const App = () => {
  const [route, setRoute] = useState<WindowRoute>(() => parseWindowRoute(window.location.search));

  useEffect(() => {
    const updateRoute = () => setRoute(parseWindowRoute(window.location.search));
    window.addEventListener('popstate', updateRoute);
    return () => window.removeEventListener('popstate', updateRoute);
  }, []);

  if (route.kind === 'detached-card') return <DetachedCardWindow cardId={route.cardId} />;
  if (route.kind === 'board') return <BoardWindow cardId={route.cardId} />;
  return <ConsoleWindow />;
};
