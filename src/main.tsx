import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import App from './App';
import { readView } from './app/viewStore';
import { setUnits } from './model/units';
import './styles.css';

// Before anything is drawn: the unit chosen here before, or the one the browser's language suggests.
setUnits(readView().units);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
