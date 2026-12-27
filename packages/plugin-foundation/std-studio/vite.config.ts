import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type PluginOption } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import UnoCSS from 'unocss/vite'
import unoConfig from '@zjarlin/ui-overlay/ui-uno'
import { vueDevTools } from '../../common/infra-ui/devtools/frontend/vite.ts'
import {
  markSourceElements,
  sourceLocatorPlugin,
} from '../../common/infra-ui/element-picker/frontend/vite.ts'
import vueDevtools from 'vite-plugin-vue-devtools'

const repoRoot = fileURLToPath(new URL('.', import.meta.url))
// std-aio 仓库根：studio/packages/plugin-foundation/std-studio 向上六级。
const workspaceRoot = path.resolve(repoRoot, '../../../../..')
const devtoolsEditorLink = {
  id: 'okm252',
  label: 'okm252 远程开发目录',
  base: 'vscode://zjarlin.zj-opener/open',
  root: workspaceRoot,
  // 用静态 IP，避免 SSH 别名依赖 mDNS 或随 LocalHostName 变化。
  remote: '192.168.31.252',
}

/** Vite Inspector 默认按 std-studio 包目录生成源码路径；改成仓库根相对路径。 */
const inspectorWorkspacePaths = {
  name: 'std-studio:inspector-workspace-paths',
  enforce: 'post' as const,
  apply: 'serve' as const,
  transform(code: string, id: string) {
    const filename = id.split('?', 1)[0]
    if (!filename.endsWith('.vue')) return

    const inspectorPath = path.relative(process.cwd(), filename).replace(/\\/g, '/')
    const workspacePath = path.relative(workspaceRoot, filename).replace(/\\/g, '/')
    if (!inspectorPath || inspectorPath === workspacePath) return

    return code.replaceAll(`${inspectorPath}:`, `${workspacePath}:`)
      .replaceAll(JSON.stringify(filename), JSON.stringify(workspacePath))
  },
}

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

/** 读取部署侧提供的编辑器工程路径；没有显式配置时回落到本地开发目录。 */
function resolveEditorLink(command: string): unknown {
  const raw = process.env.STD_DEVTOOLS_EDITOR_LINK
  if (!raw) return command === 'serve' ? devtoolsEditorLink : null
  try {
    return JSON.parse(raw) as unknown
  } catch {
    console.warn('[devtools] STD_DEVTOOLS_EDITOR_LINK 不是合法 JSON，已跳过编辑器深链配置')
    return null
  }
}

export default defineConfig(({ command }) => ({
  root: 'frontend',
  define: {
    __STD_BUILD_VERSION__: JSON.stringify(buildVersion),
    __STD_BUILD_COMMIT__: JSON.stringify(buildCommit),
    __STD_BUILD_TIME__: JSON.stringify(buildTime),
    // 编辑器工程路径只注入本地开发/调试构建；生产镜像可用 STD_DEVTOOLS_EDITOR_LINK 覆盖。
    __STD_DEVTOOLS_EDITOR_LINK__: JSON.stringify(resolveEditorLink(command)),
  },
  plugins: [
    vue({
      features: { prodDevtools: true },
      // dev 的元素检查用 vite-plugin-vue-devtools 自带的 inspector：
      // 组件标签（UiButton / el-button）和原生节点都会标上。
      // 自定义 markSourceElements 只标原生节点，点按钮会落到外层元素。
      // 生产构建没有 dev server，拾取器仍靠编译期标记。
      ...(command === 'build'
        ? {
            template: {
              compilerOptions: {
                nodeTransforms: [markSourceElements({ root: workspaceRoot })],
              },
            },
          }
        : {}),
    }),
    vueJsx(),
    ...(command === 'build'
      ? [
          sourceLocatorPlugin({
            root: workspaceRoot,
            directories: ['studio/packages/plugin-foundation/std-studio/frontend'],
          }),
        ]
      : []),
    vueDevTools(),
    inspectorWorkspacePaths,
    vueDevtools({
      componentInspector: {
        toggleButtonVisibility: 'always',
      },
    }),
    // UnoCSSVitePlugin 类型嵌套过深，TypeScript 6 与 PluginOption 比较会触发 TS2321；
    // 这里只抹平插件类型，运行时行为不变。
    UnoCSS(unoConfig) as unknown as PluginOption,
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
    // onnxruntime-web 在 Worker 里按静态 wasm 路径加载，不能被预打包改写成 blob URL。
    exclude: ['onnxruntime-web'],
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: { external: ['vue', '@deepseek-ai/cordis', '@zjarlin/cordis-ext/resolver'] },
  },
}))
