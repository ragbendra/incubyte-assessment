import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // One .env at the repository root serves both the backend and the frontend.
  envDir: '..',
  server: {
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
});
