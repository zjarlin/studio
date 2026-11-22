import AutoImport from 'unplugin-auto-import/vite'
import UnoCSS from 'unocss/vite'
import { presetWind3 } from 'unocss'
import { fileURLToPath, URL } from 'node:url'

// Preview.js 用「离组件最近的 package.json」当工程根 —— 那就是本包。
//
// 本包按仓库约定只声明 peerDependencies、不装 node_modules（依赖全部由宿主 ui/ 提供），
// 而 Preview.js 自带的 Vite 只会在本包目录里找依赖，所以必须在这里把宿主
// ui/vite.config.ts 里影响运行期的那几件事补齐：
//   1. 裸依赖（vue / element-plus / echarts / dayjs …）解析到 ui/node_modules；
//   2. 源码别名，与宿主 ui/vite.config.ts 的 resolve.alias 逐条对齐；
//   3. AutoImport（ref / reactive / useMessage / useI18n … 页面里没写 import）；
//   4. UnoCSS（class="!w-240px" 这类原子类）。
// 缺任何一项，预览要么 500 / 白屏，要么渲染成未解析标签。
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url))
const studioPackages = fileURLToPath(new URL('../../../', import.meta.url))
const hostSrc = fileURLToPath(new URL('../../../../ui/src', import.meta.url))

// 本包不装 node_modules（只声明 peerDependencies，依赖全部由宿主 ui/ 提供），
// 而 Preview.js 在**读取本配置之前**就要用 require.resolve('vue') 判工程类型，
// 所以那时本包目录下必须已经有 node_modules（逐条软链到 ui/node_modules）。
// 那条软链由 scripts/link-host-modules.mjs 建，已被 .gitignore 的 node_modules 规则忽略。

export default {
  wrapper: { path: 'preview-wrapper.vue' },
  vite: {
    plugins: [
      AutoImport({
        imports: [
          'vue',
          'vue-router',
          // 页面包的消息/词条门面来自 @ui-kit/host（宿主端口注入）。
          { '@ui-kit/host': ['useMessage', 'useI18n'] }
        ],
        dts: false
      }),
      UnoCSS({ presets: [presetWind3()] })
    ],
    resolve: {
      alias: [
        // 注意必须是 `@/` 正则：写成 `'@'` 会前缀命中 @vueuse/core、@element-plus/… 这类真包名。
        { find: /^@\//, replacement: hostSrc + '/' },
        { find: '@studio', replacement: studioPackages },
        // 与 ui/vite.config.ts 同一顺序：`@iot-assembly` 必须排在 `@iot-device` 之前。
        // 本包已经不 import `@iot-assembly`（组件库入口改成注册表驱动，见 README「边界与门禁」），
        // 这条别名留着是因为预览还兼作 out-of-tree 的 iot-assembly 组件的宿主——
        // 它自己的切片内部 import 走 `@iot-assembly/...`，少了就会解析失败。
        {
          find: '@iot-assembly',
          replacement: fileURLToPath(new URL('../iot-assembly/frontend', import.meta.url))
        },
        { find: '@iot-device', replacement: fileURLToPath(new URL('./frontend', import.meta.url)) },
        { find: '@scada', replacement: fileURLToPath(new URL('../scada-ui/frontend', import.meta.url)) },
        { find: '@ui-kit', replacement: fileURLToPath(new URL('../../common/ui-kit/frontend', import.meta.url)) },
        {
          find: '@ui-kit/system-services',
          replacement: fileURLToPath(new URL('../../common/ui-kit/frontend/system-services', import.meta.url))
        }
      ],
      // 页面包与宿主共用同一份 Vue 生态实例，否则响应式、provide/inject、指令全部失效。
      // 清单与宿主 ui/vite.config.ts 的 dedupe 一致（少一项就可能是两份实例）。
      dedupe: [
        'vue',
        'vue-router',
        'vue-i18n',
        'element-plus',
        '@element-plus/icons-vue',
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
        'leafer-ui',
        '@leafer-in/editor',
        '@leafer-ui/core',
        '@leafer-ui/draw',
        'three',
        'monaco-editor',
        '@form-create/element-ui'
      ]
    },
    server: {
      // studio/** 与 ui/** 都在预览根（本包）之外，必须放行整个仓库。
      fs: { allow: [repoRoot] }
    }
  }
}
