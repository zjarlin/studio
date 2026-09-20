import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import AutoImport from 'unplugin-auto-import/vite'
import UnoCSS from 'unocss/vite'
import { presetWind3 } from 'unocss'
import appConfig from './app.config.json'

export default defineConfig({
  base: appConfig.basePath,
  plugins: [
    vue(),
    vueJsx(),
    AutoImport({
      imports: [
        'vue',
        'vue-router',
        { '@/hooks/web/useMessage': ['useMessage'], '@/hooks/web/useI18n': ['useI18n'] }
      ],
      dts: false
    }),
    UnoCSS({ presets: [presetWind3()] })
  ],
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
