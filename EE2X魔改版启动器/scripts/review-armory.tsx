import React from 'react';
import {createRoot} from 'react-dom/client';
import {BackgroundProvider,useBackground} from '../src/model-library/BackgroundContext';
import {Armory} from '../src/armory/Armory';
import '../src/styles.css';
import '../src/model-library/model-library.css';
function Review(){const bg=useBackground();return <main><button onClick={bg.openArmory}>打开帝国武备库</button><Armory/></main>;}
const root=createRoot(document.getElementById('root')!);
root.render(<BackgroundProvider><Review/></BackgroundProvider>);
if(import.meta.hot)import.meta.hot.dispose(()=>root.unmount());
