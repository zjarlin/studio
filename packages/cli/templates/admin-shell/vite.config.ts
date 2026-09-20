import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import appConfig from './app.config.json'

export default defineConfig({
  base: appConfig.basePath,
  plugins: [vue()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
  },
  server: { port: 5173 },
  build: {
    rollupOptions: {
      output: {
        manualChunks: { 'element-plus': ['element-plus'] }
      }
    }
  }
})
