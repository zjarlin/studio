# DevTools Agent 使用指南

## 职责边界

本模块是「生产站点也能打开 Vue DevTools」的唯一实现，供所有 Vue 3 + Vite 管理后台宿主复用。

它只做三件事：

1. `vueDevTools()`：构建期把 `vite-plugin-vue-devtools` 自带的客户端页面拷进 `dist/devtools/`（可选 gzip 预压缩），并校验 `@vitejs/plugin-vue` 的 `features.prodDevtools` 是否开启。
2. `installDevTools()`：运行期注册 `__VUE_DEVTOOLS_GLOBAL_HOOK__` 与 broadcast RPC 服务，让客户端能读到组件树。
3. `DevToolsSection.vue`：管理后台里的一段入口 UI（说明 + 打开按钮）。

**不做**：不判断「谁能看」（角色/开关由宿主决定并通过参数传入），不提供登录态、不注入路由或 Pinia，不改宿主的 `base`、构建产物结构，不注册任何 Vite 专属能力（打开源码、Vite Inspect 在生产环境不存在）。

禁止在宿主仓库再复制一份 DevTools 客户端、再手写一遍 hook 注册或另起一套入口；有问题改这里。

## 真实依赖入口

- 运行期：`@zjarlin/devtools`、`@zjarlin/devtools/runtime`（`packages/common/devtools/src/runtime.ts`）。
- 构建期：`@zjarlin/devtools/vite`（`src/vite.ts`，Node 侧，含 `node:fs`，**不要**从浏览器入口导入）。
- UI：`@zjarlin/devtools/DevToolsSection.vue`。
- 裸依赖（`@vue/devtools-kit`、`@vue/devtools-core`、`vite-plugin-vue-devtools`、`element-plus`、`vue`、`vue-i18n`）全部由宿主提供：本包 `package.json` 不声明任何依赖（与 `packages/common/canvas-kernel` 一致），不装依赖、不产出 `dist/`（源码直出）。宿主缺 `vite-plugin-vue-devtools` 时构建期只 warning 并跳过客户端拷贝。

## 最小使用

```ts
// vite.config.ts（宿主）
import vue from '@vitejs/plugin-vue'
import { vueDevTools } from '@zjarlin/devtools/vite'

export default defineConfig({
  plugins: [
    // 必须开启：生产构建默认裁掉 __file / __vueParentComponent，组件树会空。
    vue({ features: { prodDevtools: true } }),
    vueDevTools()
  ],
  resolve: { dedupe: ['vue', '@vue/devtools-kit', '@vue/devtools-core', '@vue/devtools-shared'] }
})
```

```ts
// src/main.ts（宿主）：必须在 app.mount() 之前完成，且要在页面启动 3 秒内
import { installDevTools } from '@zjarlin/devtools/runtime'

await installDevTools({ enabled: devtoolsAllowed() })
const app = createApp(App)
// …use / mount
```

```vue
<!-- 管理后台入口，放在「个性化设置」里即可 -->
<DevToolsSection v-if="showDevTools" :installed="true" />
```

## 为什么必须这么接

- Vue 3 的 renderer 在**模块求值**时就调用 `setDevtoolsHook()`；钩子不存在时事件先压进 `window.__VUE_DEVTOOLS_HOOK_REPLAY__`，**3 秒后清空**。`app:init` 在 `app.mount()` 时发出，晚了就只剩空组件树。
- `__VUE_PROD_DEVTOOLS__` 必须走 `@vitejs/plugin-vue` 的 `features.prodDevtools`。该插件在 `config` 钩子里用 `features?.prodDevtools || parseDefine(define.…) ?? false` 覆盖，手写 `define` 会被它自己的默认值顶掉（同一个坑已记录在 `packages/common/element-picker/README.md`）。
- 传输只走同源 `BroadcastChannel`（`preset: 'broadcast'`）。客户端是同一 origin 的静态页，跨 origin 的窗口连不上，所以 `devToolsClientUrl()` 一律按 `window.location.origin` 拼绝对地址。
- 客户端页面全部使用相对路径且用 memory history，部署在任意 `base` 子路径下都能直接打开，不需要服务器 rewrite。

## 配置与降级

- `installDevTools({ enabled: false })` 时**不加载**任何依赖（`@vue/devtools-kit` + core + shared 合计约 50 KB gzip，必须懒加载）。
- 未启动钩子时（例如启动瞬间没有权限、后来才切换角色），按钮给出「刷新页面后再打开」的提示，不抛错。
- 客户端目录找不到（宿主没装 `vite-plugin-vue-devtools`）只 warning 并跳过拷贝，构建不失败。
- 初始化异常一律 `console.warn` 吞掉：排查工具不能拖垮业务页面。

## 生产可用 / 不可用

| 可用 | 不可用（依赖 Vite 服务端） |
| --- | --- |
| 组件树、组件 props / setup 状态 | 点击组件跳转源码（`openInEditor`） |
| Router、Pinia 状态 | Vite Inspect 标签 |
| 组件事件、性能时间线 | dev server 的 HMR 热更新链路 |

宿主不要在 UI 上承诺「源码定位」；需要源码定位时用 `packages/common/element-picker` 的 `/browser` + `/location`。

## 验证

本包无构建产物，验证随宿主执行。按宿主约定在 182 TeamCity 跑：

```bash
npm ci
npm run build
```

产物检查（构建机本地）：

```bash
ls dist/devtools/index.html dist/devtools/version.json
grep -rl "__VUE_PROD_DEVTOOLS__" dist/assets >/dev/null && echo 'prod devtools flag 仍在'
```

真实验收：部署后打开管理后台 → 个性化设置 → 打开 Vue DevTools，新窗口里能看到当前页面的组件树，并且选中节点能看到 props/state。没有这条证据不得宣称「生产可用」。

## 宿主负责的事项

- 角色/开关判定（默认建议仅 `super_admin`，演示模式放行）。
- 在用户手势里触发打开（弹窗拦截）。
- nginx/网关把 `/devtools/` 当静态资源直接服务，**不要**回落到 SPA 的 `index.html`。
- 站点对外暴露面：DevTools 能看到全部组件状态，入口必须有权限门控。
