import React from 'react';
import { createRoot } from 'react-dom/client';
import DesignDemo from './DesignDemo';
import './demo.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <DesignDemo />
  </React.StrictMode>,
);
