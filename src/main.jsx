import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/jetbrains-mono/400.css';
import './styles/fonts.js';
import './styles/tokens.css';
import './styles/app.css';
import App from './App.jsx';
import * as actions from './actions.js';
import * as templates from './templates.js';
import { getStudioRenderer } from './render/pathRender.js';
import { useStore } from './state/store.js';

// handy for automation & debugging from the console
window.__tf = { actions, templates, store: useStore, getStudioRenderer };

createRoot(document.getElementById('root')).render(<App />);
