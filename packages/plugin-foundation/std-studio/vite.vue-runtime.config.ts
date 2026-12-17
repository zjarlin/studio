import { resolve } from 'node:path'
import { defineConfig } from 'vite'

/**
 * 壳通过 import map 给主应用和运行期插件共用一份 Vue。预编译的 browser.prod 包已经裁掉
 * 生产 DevTools 探针，因此这份共享运行期必须从 bundler 入口重新构建并显式打开探针。
 */
export default defineConfig({
  define: {
    'process.env.NODE_ENV': '"production"',
    __VUE_OPTIONS_API__: true,
    __VUE_PROD_DEVTOOLS__: true,
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: resolve(import.meta.dirname, 'frontend/vue-runtime.ts'),
      formats: ['es'],
      fileName: 'vue',
    },
    rollupOptions: {
      output: { codeSplitting: false },
    },
  },
})
