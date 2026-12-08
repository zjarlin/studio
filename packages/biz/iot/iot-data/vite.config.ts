import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))

/**
 * 只构建 `./standalone` 这一张脸。
 *
 * 运行时前提只有 `vue`：不 external `element-plus`，也不再 import 它的 CSS。
 * 页面是语义化 HTML + 自带 CSS，`--el-*` 变量只是可选的宿主主题输入。
 *
 * 宿主页面（`pages.ts` 与 `frontend/views`）由宿主 Vite 直接吃源码，进不了这个产物。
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
      /**
       * 只外链 `vue`（peer）；`vue-router` 只以结构接口出现（`IotDataRouter`），不会被引用。
       *
       * UI 框架与宿主包这里**直接让构建失败**，而不是默默打进产物：
       * 打进去 = 消费方多背一份 Element Plus；当成外链 = 消费方运行时找不到模块。
       * 两种都不可接受，所以在解析阶段就响亮地停住（`scripts/build.mjs` 还会再验一次）。
       */
      external: (id) => {
        if (id === 'vue' || id.startsWith('vue/')) return true
        if (id === 'element-plus' || id.startsWith('element-plus/')) {
          throw new Error(
            `[iot-data] 独立产物不允许依赖 UI 框架：${id}。页面必须用语义化 HTML + 自带 CSS。`
          )
        }
        if (id === 'vue-router' || id.startsWith('vue-router/')) {
          throw new Error(
            `[iot-data] 独立产物不允许依赖 vue-router：${id}。路由只走结构接口 IotDataRouter。`
          )
        }
        if (id.startsWith('@zjarlin/')) {
          throw new Error(`[iot-data] 独立产物不允许依赖宿主包：${id}。`)
        }
        return false
      }
    },
    emptyOutDir: true,
    minify: false,
    sourcemap: true
  }
})
