import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Use relative asset paths so the built bundle works under any subpath (itch.io serves HTML5
  // games from /html/12345/index.html — without this, all /assets/* requests 404).
  base: './',
})
