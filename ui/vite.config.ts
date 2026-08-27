import { visualizer } from "rollup-plugin-visualizer";
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import path from 'path'

// Opt-in: it writes stats.html and opens a browser, which is noise in a Docker build
const analyze = process.env.ANALYZE === 'true'

export default defineConfig({
  plugins: [
    react(),
    ...(analyze
      ? [visualizer({
          open: true,
          gzipSize: true,
          brotliSize: true,
        })]
      : []),
  ],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  build: {
    target: 'es2022',
    modulePreload: {
      polyfill: false,
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@chakra-ui')) return 'chakra';
          if (id.includes('node_modules/react-dom')) return 'react';
          // Only the result panels chart anything, and they are lazy-loaded
          if (id.includes('node_modules/recharts')) return 'charts';
          if (id.includes('node_modules/d3-')) return 'charts';
          if (id.includes('node_modules/victory-vendor')) return 'charts';
        },
      },
    },
  },
  server: {
      host: true,
      port: 8080,
      strictPort: true,
      proxy: {
        '/api': {
          target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:8000',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
});
