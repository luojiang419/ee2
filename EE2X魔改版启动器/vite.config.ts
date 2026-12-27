import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 1420,
    strictPort: true
  },
  build: {rollupOptions:{output:{manualChunks(id){
    if(id.includes('/node_modules/three/build/'))return 'three-core';
    if(id.includes('/node_modules/three/examples/'))return 'three-effects';
    if(id.includes('/node_modules/react-dom/')||id.includes('/node_modules/react/')||id.includes('/node_modules/scheduler/'))return 'react-runtime';
  }}}},
  clearScreen: false
});
