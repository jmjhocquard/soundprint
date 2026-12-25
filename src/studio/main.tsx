import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '../styles.css';
import './desk.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { Fault, FaultGuard } from './Fault.tsx';
import { openStudio } from './start.ts';

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element.');
const studio = await openStudio().catch((error: unknown) => {
  console.error(error);
  return null;
});
createRoot(root).render(
  <StrictMode>
    <FaultGuard>{studio ? <App {...studio} /> : <Fault />}</FaultGuard>
  </StrictMode>,
);
