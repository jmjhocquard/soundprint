import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '../styles.css';
import './desk.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { openSession } from './start.ts';

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element.');
const session = openSession();
createRoot(root).render(
  <StrictMode>
    <App session={session} />
  </StrictMode>,
);
