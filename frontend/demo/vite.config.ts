import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { licences } from '../licences.ts'

// Builds the demo website: the same pages as the app, without a backend. See demo/main.tsx.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // Relative addresses, so that the demo also works in a subfolder of a website.
  base: './',
  plugins: [react(), licences()],
  // The part that writes PDFs, and the samples.
  build: { chunkSizeWarningLimit: 1300 },
})
