import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import { vueDevTools as studioDevTools } from '@zjarlin/devtools/vite'
import { pageCatalog } from '@zjarlin/permission-meta/page-catalog-plugin'
import vueJsx from '@vitejs/plugin-vue-jsx'
import AutoImport from 'unplugin-auto-import/vite'
import UnoCSS from 'unocss/vite'
import { presetWind3 } from 'unocss'
import appConfig from './app.config.json'

/** 向上找到含 studio/packages 的仓库根：flat（ui/ 在根）与 legacy（apps/<app>/ui）都能解析。 */
const resolveStudioPackages = () => {
  let directory = fileURLToPath(new URL('.', import.meta.url))
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(directory, 'studio', 'packages')
    if (existsSync(path.join(candidate, 'biz', 'iot', 'pages.ts'))) {
      return candidate
    }
    const parent = path.dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  throw new Error('未找到 studio/packages：应用必须检出 studio 子模块')
}

export default defineConfig(({ command, mode, isPreview }) => {
  const environment = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'API_PROXY_')
  const proxy =
    appConfig.apiBase.startsWith('/') && !appConfig.apiBase.startsWith('//')
      ? {
          [appConfig.apiBase]: {
            target: environment.API_PROXY_TARGET || 'http://127.0.0.1:48080',
            changeOrigin: true
          }
        }
      : undefined

  return {
    base: appConfig.basePath,
    plugins: [
      ...pageCatalog({ hostViews: ['src/pages', 'src/views'] }),
      // 生产构建也要能打开 DevTools：features.prodDevtools 关掉会让组件树变空。
      // dev server 用官方插件；生产由 studio 插件把客户端拷进 dist/devtools/。
      vue({ features: { prodDevtools: true } }),
      vueJsx(),
      command === 'serve' && !isPreview && vueDevTools(),
      studioDevTools(),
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
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // 前端复用的唯一实现在 studio/packages：页面包与基础 UI 都从这里引用，
        // 不再复制副本，改一遍 studio 所有应用同时生效。
        // 运维工单页面包（保养/维修/巡检/故障上报）单独成包：只需要 IoT 主体的应用不引用它。
        // 必须排在 @iot 之前，避免被 `@iot` 前缀别名抢先匹配。
        '@iot-workorder': path.join(resolveStudioPackages(), 'biz', 'iot-workorder', 'src'),
        '@iot': path.join(resolveStudioPackages(), 'biz', 'iot', 'src'),
        '@ui-kit': path.join(resolveStudioPackages(), 'common', 'ui-kit', 'src'),
        '@metadata-ui': path.join(
          resolveStudioPackages(),
          'common',
          'metadata-ui',
          'src',
          'index.ts'
        )
      },
      // 包内裸依赖不在本应用 node_modules 下，必须 dedupe 回应用根依赖。
      dedupe: [
        'vue',
        'vue-router',
        'vue-i18n',
        'element-plus',
        '@element-plus/icons-vue',
        '@form-create/element-ui',
        'echarts',
        'axios',
        'lodash-es',
        'dayjs',
        'pinia',
        'pinyin-pro',
        '@vueuse/core',
        '@amap/amap-jsapi-loader',
        'ag-grid-community',
        'ag-grid-vue3',
        'vue-types',
        // DevTools 运行期依赖在 studio 包内 import，必须与应用共用同一份实例。
        '@vue/devtools-kit',
        '@vue/devtools-core',
        '@vue/devtools-shared'
      ]
    },
    server: {
      port: 5173,
      proxy,
      // studio 是仓库内的相邻子模块，dev server 需要读到 packages 源码（含 @zjarlin/devtools 等 file: 依赖）。
      fs: {
        allow: [fileURLToPath(new URL('.', import.meta.url)), path.dirname(resolveStudioPackages())]
      }
    },
    preview: { proxy },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [{ name: 'element-plus', test: /[\\/]node_modules[\\/]element-plus[\\/]/ }]
          }
        }
      }
    }
  }
})
