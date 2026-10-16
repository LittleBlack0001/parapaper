import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // Lists every emitted file, hashed names included, so the service worker
    // can precache the whole app (scripts/inject-sw.mjs reads it, then deletes it).
    manifest: true,
  },
  server: {
    port: 5173,
    // Proxy /api to the FastAPI backend so the browser only ever talks to one
    // origin. PDF previews are same-origin blobs as a result.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
