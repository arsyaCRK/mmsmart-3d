import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    modulePreload: {
      resolveDependencies: (_filename, deps) =>
        deps.filter((dep) => !dep.includes('three-vendor') && !dep.includes('WorldCanvas')),
    },
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'scheduler'],
          'motion-vendor': ['framer-motion', 'lucide-react'],
          'three-vendor': ['three', '@react-three/fiber'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
