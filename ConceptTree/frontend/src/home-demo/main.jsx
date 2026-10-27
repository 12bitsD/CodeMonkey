import React from 'react';
import { createRoot } from 'react-dom/client';
import HomeDemo from './HomeDemo';
import './home-demo.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HomeDemo />
  </React.StrictMode>,
);
