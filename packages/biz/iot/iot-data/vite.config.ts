import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))

/**
 * 只构建 `./standalone` 这一张脸。
 *
 * 宿主页面（`pages.ts` 与 `frontend/views`）由宿主 Vite 直接吃源码，进不了这个产物。
 * `element-plus` / `vue` 走外部依赖；但 `element-plus/dist/index.css?inline` 必须留在
 * 产物里 —— 那是「一行 render 自带样式」的实现，不能被 external 掉。
 */
export default defineConfig({
  root,
  plugins: [vue()],
  build: {
    lib: {
      entry: fileURLToPath(new URL('./frontend/standalone/index.ts', import.meta.url)),
      formats: ['es'],
      fileName: () => 'standalone.js'
    },
    rollupOptions: {
      external: (id) => {
        if (id === 'vue' || id === 'vue-router' || id === 'vue-i18n') return true
        if (id === 'element-plus' || id === '@element-plus/icons-vue') return true
        if (id.startsWith('element-plus/') && !id.includes('?inline')) return true
        return false
      }
    },
    emptyOutDir: true,
    minify: false,
    sourcemap: true
  }
})
