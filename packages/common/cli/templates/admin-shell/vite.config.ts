import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import { vueDevTools as studioDevTools } from '@zjarlin/devtools/vite'
// 元素拾取：编译期把「这段 DOM 写在哪个文件第几行」写进元素属性，
// 生产站点上也能回答「这块界面来自哪个 .vue」。与 DevTools 面板的十字准星配套。
import { markSourceElements, sourceLocatorPlugin } from '@zjarlin/element-picker/vite'
// 权限指令降级：v-hasPermi / v-hasRole 在编译期改写成 v-if。
// 运行期指令只能 display:none（子组件已经挂载、onMounted 已经发请求），
// 只有 v-if 才能保证「没权限 = 组件不存在 = 接口不调用」。
import { demotePermissionDirectives } from '@zjarlin/permission-meta/directive'
import { pageCatalog } from '@zjarlin/permission-meta/page-catalog-plugin'
import vueJsx from '@vitejs/plugin-vue-jsx'
import AutoImport from 'unplugin-auto-import/vite'
import UnoCSS from 'unocss/vite'
import { presetWind3 } from 'unocss'
// ui-kit 的 Icon 走与宿主同一套 purge-icons 管线；生成宿主必须带上这个插件，
// 否则 @purge-icons/generated 在 vue-tsc 阶段解析失败。
import PurgeIcons from 'vite-plugin-purge-icons'
// 构建期配置与 src/config.ts 用同一个解析器：这里要的 base 与 apiBase 是同一批 VITE_*，
// 两边各写一套取值规则迟早会漂（典型症状：产物资源走 /admin/，而请求还在 /admin-api）。
// Vite 配置文件不走 resolve.alias，studio 源码只能相对引用；必须带 .ts 扩展名
// （Vite 8 的 configLoader 按原生 ESM 解析配置文件）。
import { readBuildConfiguration } from '../studio/packages/common/config-center/src/env.ts'

/** 向上找到含 studio/packages 的仓库根：flat（ui/ 在根）与 legacy（apps/<app>/ui）都能解析。 */
const resolveStudioPackages = () => {
  let directory = fileURLToPath(new URL('.', import.meta.url))
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(directory, 'studio', 'packages')
    if (existsSync(path.join(candidate, 'common', 'ui-kit', 'package.json'))) {
      return candidate
    }
    const parent = path.dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  throw new Error('未找到 studio/packages：应用必须检出 studio 子模块')
}

/** 本应用前端目录（flat 布局是 <repo>/ui，legacy 布局是 <repo>/apps/<app>/ui）。 */
const uiRoot = fileURLToPath(new URL('.', import.meta.url))

/**
 * 源码位置的基准要取**仓库根**：位置属性是仓库内相对路径，
 * 跨 ui/src 与 studio/packages 时必须指到同一层，否则卡片给出的是错目录。
 */
const repoRoot = path.dirname(path.dirname(resolveStudioPackages()))

/** 清单要扫的目录：相对仓库根，随布局（flat / legacy）自动算，不写死 `ui/src`。 */
const sourceDirectories = [
  path.relative(repoRoot, path.join(uiRoot, 'src')),
  path.relative(repoRoot, resolveStudioPackages())
].map((directory) => directory.split(path.sep).join('/'))

/**
 * 启动时打印「浏览器实际请求哪个地址」。
 *
 * 走同源代理时，浏览器 Network / DevTools 的「请求网址」只有本机 dev server
 * （`http://localhost:5173/admin-api/**`）—— 代理跑在 Node 进程里，真实上游对浏览器不可见，
 * 排查问题时会被误当成后端地址。直连模式则原样显示后端域名。两种模式都说清楚。
 */
function apiBaseBanner(apiBase: string, proxyTarget: string): Plugin {
  return {
    name: 'admin-shell:api-base-banner',
    apply: 'serve',
    configureServer(server) {
      const { host, port } = server.config.server
      const origin = `http://${host ?? 'localhost'}:${port ?? 5173}`
      server.config.logger.info(
        /^https?:\/\//i.test(apiBase)
          ? `  \u001b[32m接口\u001b[0m  浏览器直连 ${apiBase}`
          : `  \u001b[33m接口\u001b[0m  Vite 同源代理 ${apiBase} → ${proxyTarget}\n` +
              `        浏览器看到的是 ${origin}${apiBase}/**（真实后端在服务端转发，Network 里看不到），` +
              `要看到真实域名就把 VITE_API_BASE 写成绝对地址。`
      )
    }
  }
}

/**
 * `index.html` 的 `<title>` 用 `%VITE_APP_TITLE%` 占位。
 *
 * Vite 只替换「已定义」的变量：`VITE_APP_TITLE` 为空时会把占位符原样留在产物里，
 * 浏览器标签页就会显示字面上的 `%VITE_APP_TITLE%`。这里把未解析的占位清成空串，
 * 由运行期配置（后端 `ui.title`）接管 —— 宁可是空标题，也不要露出内部变量名。
 */
function indexTitlePlaceholder(): Plugin {
  return {
    name: 'admin-shell:index-title-placeholder',
    // `order: 'post'`：Vite 内部的 html env 替换在 `pre` 阶段跑，晚一步才能看到
    // 「没被替换」的残留占位（并列 order 时先后顺序不保证）。
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replaceAll('%VITE_APP_TITLE%', '')
    }
  }
}

export default defineConfig(({ command, mode, isPreview }) => {
  const envDir = fileURLToPath(new URL('.', import.meta.url))
  const environment = loadEnv(mode, envDir, 'API_PROXY_')
  const proxyTarget = environment.API_PROXY_TARGET || 'http://127.0.0.1:48080'
  // 浏览器实际使用的 API 前缀。只认 VITE_API_BASE —— 运行期配置要请求后端，不能反过来
  // 让「配置里写着后端在哪」来决定后端在哪。
  const buildConfig = readBuildConfiguration(loadEnv(mode, envDir, 'VITE_'))
  const browserApiBase = buildConfig.apiBase
  // 只代理「根相对」的前缀。VITE_API_BASE 写成绝对地址时浏览器直连后端，不注册代理项
  //（注册了也不会被用到，反而让人以为请求经过了 dev server）。
  const proxy =
    browserApiBase.startsWith('/') && !browserApiBase.startsWith('//')
      ? { [browserApiBase]: { target: proxyTarget, changeOrigin: true } }
      : undefined

  return {
    base: buildConfig.basePath,
    plugins: [
      ...pageCatalog({ hostViews: ['src/pages', 'src/views'] }),
      // 生产构建也要能打开 DevTools：features.prodDevtools 关掉会让组件树变空
      // （组件树一空，元素拾取也拿不到组件链）。dev server 用官方插件；
      // 生产由 studio 插件把客户端拷进 dist/devtools/。
      vue({
        features: { prodDevtools: true },
        // 在编译器里写属性（不是在源码字符串上插字符），sourcemap 不受影响。
        template: {
          compilerOptions: {
            nodeTransforms: [
              markSourceElements({ root: repoRoot }),
              // dev server 打印存量调用点（文件:行:列），构建时不刷屏。
              demotePermissionDirectives({ warn: command === 'serve' })
            ]
          }
        }
      }),
      // 生产构建的 __file 只剩 basename，靠这份本地 .vue 清单还原目录。
      sourceLocatorPlugin({ root: repoRoot, directories: sourceDirectories }),
      vueJsx(),
      command === 'serve' && !isPreview && vueDevTools(),
      studioDevTools(),
      apiBaseBanner(browserApiBase, proxyTarget),
      indexTitlePlaceholder(),
      AutoImport({
        imports: [
          'vue',
          'vue-router',
          // 页面包唯一使用的消息/词条门面来自 @ui-kit/host（宿主端口注入），
          // 不再 auto-import 应用壳的 hooks —— 那会让包绑定壳的 i18n 与路由。
          { '@ui-kit/host': ['useMessage', 'useI18n'], '@ui-kit/utils/formRules': ['required'] }
        ],
        dts: false
      }),
      UnoCSS({ presets: [presetWind3()] }),
      // purge-icons 的「本地图标集」在 ESM 宿主里不可用：@purge-icons/core 用
      // require('@iconify/json/json/<name>.json') 读包，而生成的宿主是 "type":"module"，
      // 动态 require 必然抛 Dynamic require ... is not supported，于是回落到
      // https://raw.githubusercontent.com/iconify/collections-json；182 到 GitHub raw
      // 不稳（实测 ETIMEDOUT），CI 因此间歇失败。这里显式指定可达镜像，
      // 并把扫描范围限定在源码，避免把 dist 里的压缩 JS 当图标名解析出无效集合。
      PurgeIcons({
        iconSource: 'remote',
        remoteDataAPI: 'https://registry.npmmirror.com/@iconify/json/latest/files/json',
        content: [
          'index.html',
          'src/**/*.{vue,ts,tsx,js,jsx}',
          '../studio/packages/**/*.{vue,ts,tsx,js,jsx}'
        ]
      })
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // 前端复用的唯一实现在 studio/packages：页面包与基础 UI 都从这里引用，
        // 不再复制副本，改一遍 studio 所有应用同时生效。
        '@studio': resolveStudioPackages(),
        '@ui-kit': path.join(resolveStudioPackages(), 'common', 'ui-kit', 'src'),
        // 运行期配置中心：指向包源码，不依赖 node_modules 里是否已装 file: 依赖。
        '@zjarlin/config-center': path.join(
          resolveStudioPackages(),
          'common',
          'config-center',
          'src'
        ),
        // 登录页功能包：路由与组件端口都从这里取，同样直指包源码。
        '@zjarlin/feature-login': path.join(
          resolveStudioPackages(),
          'common',
          'feature-login',
          'src'
        ),
        // 系统管理 REST 的唯一实现在 @zjarlin/system-api，页面包与宿主都直接 import。
        '@zjarlin/system-api': path.join(resolveStudioPackages(), 'system', 'system-api', 'src')
      },
      // 包内裸依赖不在本应用 node_modules 下，必须 dedupe 回应用根依赖。
      dedupe: [
        'deep-chat',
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
