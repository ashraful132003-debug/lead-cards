import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Relative base so a production build works from a domain root *and* from a
  // subpath (github.io/lead-cards/) without a rebuild. Shards are fetched
  // relative to the document, so they follow wherever the app is deployed.
  base: './',
  server: { port: 5173 },
  build: { outDir: 'dist', assetsDir: 'assets' },
})
