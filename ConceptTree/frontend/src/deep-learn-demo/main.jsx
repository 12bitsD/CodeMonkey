import React from 'react';
import { createRoot } from 'react-dom/client';
import DeepLearnDemo from './DeepLearnDemo';
import './deep-learn-demo.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <DeepLearnDemo />
  </React.StrictMode>,
);
