import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  base: '/screening/',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          const name = id.match(/\/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
          if (!name) return;
          if (['react', 'react-dom', 'scheduler'].includes(name)) return 'react-runtime';
          if (['react-router', 'react-router-dom'].includes(name)) return 'router';
          if (['react-redux', '@reduxjs/toolkit', 'redux', 'redux-thunk', 'reselect', 'immer'].includes(name))
            return 'store';
          if (name.startsWith('@mui/') || name.startsWith('@emotion/')) return 'material-ui';
        },
      },
    },
  },
});
