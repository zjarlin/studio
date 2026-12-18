import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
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

// 构建期把底座版本钉进前端产物：版本号来自本包 package.json，commit/时间来自 git。
// 镜像构建等没有 .git 的场景可通过 STD_BUILD_COMMIT / STD_BUILD_TIME 显式传入。
function gitOut(args: string): string {
  try {
    return execSync(`git ${args}`, { cwd: repoRoot, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}
const buildVersion = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string }).version ?? '0.0.0'
const buildCommit = process.env.STD_BUILD_COMMIT || gitOut('rev-parse --short HEAD')
const buildTime = process.env.STD_BUILD_TIME || gitOut('log -1 --format=%cd --date=format:%Y-%m-%dT%H:%M:%S') || new Date().toISOString()
const elementPickerRoot = fileURLToPath(new URL('../../common/infra-ui/element-picker/frontend/', import.meta.url))

export default defineConfig(({ command }) => ({
  root: 'frontend',
  define: {
    __STD_BUILD_VERSION__: JSON.stringify(buildVersion),
    __STD_BUILD_COMMIT__: JSON.stringify(buildCommit),
    __STD_BUILD_TIME__: JSON.stringify(buildTime),
  },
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
      ...(command === 'serve' ? { '@zjarlin/cordis-ext/resolver': '/cordis-ext-resolver.js' } : {}),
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
    rollupOptions: { external: ['vue', '@deepseek-ai/cordis', '@zjarlin/cordis-ext/resolver'] },
  },
}))
