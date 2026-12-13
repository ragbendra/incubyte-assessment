import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Date logic is tested against a fixed local timezone so results never depend on the machine.
process.env.TZ = 'Asia/Kathmandu';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    restoreMocks: true,
    env: {
      VITE_API_BASE_URL: 'http://localhost/api',
      VITE_CURRENCY_CODE: 'INR',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['src/**'],
      exclude: ['src/test/**', 'src/main.tsx', 'src/vite-env.d.ts'],
    },
  },
});
