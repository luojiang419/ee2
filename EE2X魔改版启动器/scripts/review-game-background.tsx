import React from 'react';
import {createRoot} from 'react-dom/client';
import {GameBackgroundSettings} from '../src/components/GameBackgroundSettings';
import '../src/styles.css';
const root = createRoot(document.getElementById('root')!);
root.render(<main><GameBackgroundSettings gameDir="G:/隔离游戏"/></main>);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
