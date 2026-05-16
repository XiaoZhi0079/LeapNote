import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './app/App';
import { NoteHelperStoreProvider } from './app/NoteHelperStore';
import './styles/tokens.css';
import './styles/base.css';
import './styles/console.css';
import './styles/detached-card.css';
import './styles/board.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <NoteHelperStoreProvider>
      <App />
    </NoteHelperStoreProvider>
  </React.StrictMode>
);
