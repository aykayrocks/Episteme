import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { licences } from './licences.ts'

export default defineConfig({
  plugins: [react(), licences()],
  // The part that writes PDFs is large. The browser gets it only when somebody wants one.
  build: { chunkSizeWarningLimit: 1300 },
  server: {
    host: '127.0.0.1',
    // During development the page and the backend are two programs on two ports.
    // Vite passes every request that starts with /api on to the backend.
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
  test: {
    // jsdom imitates a browser page, so component tests run without opening one.
    environment: 'jsdom',
    setupFiles: ['src/testSetup.ts'],
  },
})
