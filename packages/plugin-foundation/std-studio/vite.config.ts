import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import UnoCSS from 'unocss/vite'
import { presetWind3 } from 'unocss'
import { vueDevTools } from '../../common/infra-ui/devtools/frontend/vite.ts'
import {
  markSourceElements,
  sourceLocatorPlugin,
} from '../../common/infra-ui/element-picker/frontend/vite.ts'

const repoRoot = fileURLToPath(new URL('.', import.meta.url))
const elementPickerRoot = fileURLToPath(new URL('../../common/infra-ui/element-picker/frontend/', import.meta.url))

export default defineConfig({
  root: 'frontend',
  plugins: [
    vue({
      features: { prodDevtools: true },
      template: {
        compilerOptions: {
          nodeTransforms: [markSourceElements({ root: repoRoot })],
        },
      },
    }),
    vueJsx(),
    sourceLocatorPlugin({ root: repoRoot, directories: ['frontend'] }),
    vueDevTools(),
    UnoCSS({ presets: [presetWind3()] }),
  ],
  resolve: {
    // 拾取器以 dist 发布，workspace 源码还没有构建产物时仍要能在开发与生产打包中解析。
    alias: {
      '@zjarlin/element-picker/browser': `${elementPickerRoot}browser.ts`,
      '@zjarlin/element-picker/location': `${elementPickerRoot}location.ts`,
      '@zjarlin/element-picker/editor-bridge': `${elementPickerRoot}editor-bridge.ts`,
      '@zjarlin/element-picker/vite': `${elementPickerRoot}vite.ts`,
    },
    dedupe: [
      'vue',
      '@vue/runtime-core',
      '@vue/runtime-dom',
      '@vue/reactivity',
      '@vue/shared',
      '@deepseek-ai/cordis',
      'element-plus',
      '@element-plus/icons-vue',
      '@vue/devtools-kit',
      '@vue/devtools-core',
      '@vue/devtools-shared',
    ],
  },
  optimizeDeps: {
    include: ['deep-chat'],
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: { external: ['vue', '@deepseek-ai/cordis'] },
  },
})
