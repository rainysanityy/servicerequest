import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Frontend-Tests: jsdom + React Testing Library. Getrennt von vite.config.ts (Build und Dev-Proxy).
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
});
