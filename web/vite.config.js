import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // the browser asks Vite for /api/..., Vite forwards it to Node-RED.
    // Same origin for the browser, so no CORS problems while developing.
    proxy: {
      '/api': 'http://localhost:1880',
    },
  },
})
