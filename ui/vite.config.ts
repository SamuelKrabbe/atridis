import { visualizer } from "rollup-plugin-visualizer";
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import path from 'path'

// Opcional: grava stats.html e abre um navegador, ruído inútil no build do Docker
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
          // Só os painéis de resultado usam gráficos, e eles carregam sob demanda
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
