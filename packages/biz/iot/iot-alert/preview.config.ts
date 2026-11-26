import AutoImport from "unplugin-auto-import/vite";
import UnoCSS from "unocss/vite";
import { presetWind3 } from "unocss";
import { fileURLToPath, URL } from "node:url";

// Preview.js 用「离组件最近的 package.json」当工程根 —— 那就是本包。
// 本包只声明 peerDependencies（依赖由宿主 ui/ 提供），所以这里必须补齐：
//   1. 裸依赖（vue / element-plus / vue-router / vue-i18n …）解析到 ui/node_modules；
//   2. 源码别名，与宿主 ui/vite.config.ts 对齐；
//   3. AutoImport（页面里 useMessage / useI18n 没写 import）；
//   4. UnoCSS（class="w-100%" 这类原子类）。
//
// 与 packages/biz/iot/iot-device/preview.config.ts 同一套写法，路径深度也相同。
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const uiRoot = fileURLToPath(new URL("../../../../ui", import.meta.url));
const hostSrc = fileURLToPath(new URL("../../../../ui/src", import.meta.url));
const uiKit = fileURLToPath(new URL("../../common/ui-kit", import.meta.url));

export default {
  wrapper: { path: "PreviewWrapper.vue" },
  vite: {
    plugins: [
      AutoImport({
        imports: ["vue", "vue-router", { "@ui-kit/host": ["useMessage", "useI18n"] }],
        dts: false
      }),
      UnoCSS({ presets: [presetWind3()] })
    ],
    resolve: {
      alias: [
        // `@/` 必须是正则：写成 "@" 会前缀命中 @vueuse/core、@element-plus/… 这类真包名。
        { find: /^@\//, replacement: hostSrc + "/" },
        { find: "@studio", replacement: fileURLToPath(new URL("../../", import.meta.url)) },
        // 精确项必须排在 @ui-kit 之前：@ui-kit/* 会把 system-services 解析成目录，
        // 而该目录没有 index.ts（出口是 services.ts）。
        {
          find: /^@ui-kit\/system-services$/,
          replacement: uiKit + "/frontend/system-services/services.ts"
        },
        { find: /^@ui-kit\/system-services\//, replacement: uiKit + "/frontend/system-services/" },
        { find: "@ui-kit", replacement: uiKit + "/frontend" },
        // 本包 node_modules 只链了 ui-kit / cordis-ext / runtime-crud-ui（peerDependencies），
        // 预览外壳要用的这几个包不在其中，显式指向源码。
        // 精确项：i18n 的 ./messages 出口是 frontend/messages/index.ts，不是 <root>/messages。
        {
          find: /^@zjarlin\/i18n\/messages$/,
          replacement: fileURLToPath(new URL("../../common/infra-ui/i18n/frontend/messages/index.ts", import.meta.url))
        },
        { find: "@zjarlin/i18n", replacement: fileURLToPath(new URL("../../common/infra-ui/i18n", import.meta.url)) },
        {
          find: "@zjarlin/system-dict-ui",
          replacement: fileURLToPath(new URL("../../system/system-dict", import.meta.url))
        },
        {
          find: "@zjarlin/system-permission",
          replacement: fileURLToPath(new URL("../../system/system-permission", import.meta.url))
        }
      ],
      // 与宿主共用同一份 Vue 生态实例，否则响应式 / provide-inject / 指令全部失效。
      dedupe: [
        "vue",
        "vue-router",
        "vue-i18n",
        "element-plus",
        "@element-plus/icons-vue",
        "axios",
        "lodash-es",
        "dayjs",
        "@vueuse/core",
        "vue-types"
      ]
    },
    server: {
      // studio/** 与 ui/** 都在预览根（本包）之外，必须放行整个仓库。
      fs: { allow: [repoRoot, uiRoot] }
    }
  }
};
