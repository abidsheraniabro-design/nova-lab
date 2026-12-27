import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Electron packages the renderer via file://; relative asset URLs avoid /assets 404s.
  base: './',
  plugins: [react()],
})
