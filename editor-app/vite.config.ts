import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const cacheDir = process.env.VITE_CACHE_DIR
const disableOptimizeDeps = process.env.VITE_DISABLE_OPTIMIZE_DEPS === '1'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  ...(cacheDir ? { cacheDir } : {}),
  ...(disableOptimizeDeps ? { optimizeDeps: { disabled: true } } : {}),
})
