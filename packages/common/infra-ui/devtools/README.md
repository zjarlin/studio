# @zjarlin/devtools

生产构建也能打开的 Vue DevTools：宿主管后台页面**底部居中一个胶囊**，点开是**页内面板**（组件树 / 状态 / 路由 / Pinia），旁边的十字准星是**元素拾取**。

**悬浮入口默认隐藏**，不盖业务内容；从「个性化设置 → 开发者工具」打开一次后按当前浏览器记住。胶囊右侧的 `×` 可再次隐藏，与设置里的开关同源。

- 使用与边界：[AGENTS.md](./AGENTS.md)
- 源码：[`frontend/vite.ts`](./frontend/vite.ts)（构建期拷贝客户端）、[`frontend/runtime.ts`](./frontend/runtime.ts)（hook + RPC + 悬浮层）、[`frontend/DevToolsSection.vue`](./frontend/DevToolsSection.vue)（设置里的说明/开关）

## 形态

```
                                        ┌──────────────────────────────┐
                                        │  页内 iframe：Vue DevTools   │
                                        │  组件树 / 状态 / 路由 / Pinia│
                                        └──────────────────────────────┘
              ┌──────────────────────────────────────────────┐
              │  ◇ Vue DevTools  │  ✛  │  拾取中…  │  ✕  │   ← 屏幕底部居中（默认隐藏）
              └──────────────────────────────────────────────┘
                    ┌──────────────────────────────┐
                    │ 元素定位  ui/src/x.vue:12:3  │  ← 拾取结果卡片（屏幕中央底部）
                    └──────────────────────────────┘
```

不开新窗口：`window.open` 会丢掉「用户当前看到的页面状态」，还容易被拦截；官方 dev overlay 也是页内浮条 + 页内 iframe。

## 三层

| 入口 | 职责 | 运行位置 |
| --- | --- | --- |
| `@zjarlin/devtools/vite` | 把官方客户端拷进 `dist/devtools/`，校验 `features.prodDevtools` | 构建期（Node） |
| `@zjarlin/devtools/runtime` | 提前注册 devtools hook，注册 `iframe` + `broadcast` 通道，按偏好挂出底部胶囊（默认隐藏） | 浏览器 |
| `@zjarlin/devtools/DevToolsSection.vue` | 「个性化设置」里的说明 + 显示入口开关 + 打开面板 | 浏览器 |

## 接入三步

```ts
// 1. vite.config.ts
import { markSourceElements, sourceLocatorPlugin } from '@zjarlin/element-picker/vite'

vue({
  features: { prodDevtools: true },
  template: { compilerOptions: { nodeTransforms: [markSourceElements({ root: repoRoot })] } }
}),
sourceLocatorPlugin({ root: repoRoot, directories: ['ui/src', 'studio/packages'] }),
vueDevTools(),
```

```ts
// 2. frontend/main.ts：mount 之前
await installDevTools({
  enabled: devtoolsAllowed(),
  // 「在 VS Code 打开」的目标：第一个是默认动作，选过即记住。
  editorLink: appConfig.devtools?.editorLinks,
  // dev 下接管官方检查器的「打开编辑器」：它默认让 dev server 那台机器开，不是浏览器这台。
  viteBase: 'ui'
})
```

```vue
<!-- 3. 个性化设置里（说明 + 「显示底部入口」开关 + 打开面板；入口默认隐藏） -->
<DevToolsSection v-if="devtoolsAllowed()" />
```

不使用 compiletime/Inversify 装配的 Cordis 宿主（如标准插件宿主），可以在 `createApp()` 之前装载
`@zjarlin/devtools/cordis-plugin` 的 `devToolsPlugin({ allowed })` 等价完成第 2 步；`allowed` 由宿主
自己的配置/角色判定。Vite 的第 1 步与设置入口的第 3 步仍然需要宿主提供。装载成功后插件通过
Cordis 服务 `std:devtools` 暴露 `{ open, close, installed, visible }`，插件页面可 `inject: ['std:devtools']`
按需打开面板。

宿主要按 `base` 部署时无需额外配置：

- 构建期只把客户端拷到 `dist/devtools/`（Vite 的 `base` 只改 URL，不会在 dist 里再建一层目录）。
- 运行期按 `import.meta.env.BASE_URL` 拼地址，`basePath: "/console/"` 时打开的是 `/console/devtools/index.html`。
- 网关按 `/(?:.*/)?devtools/` 匹配静态目录并返回 404、不回落到 SPA；见 `studio/scripts/deploy/nginx.conf`。

## 关键顺序

1. `installDevTools()` 必须在 `createApp()` / `mount()` **之前** `await`（钩子迟到 3 秒就丢事件）。
2. `setIframeServerContext(iframe)` 必须在 `iframe.src = …` **之前**（否则面板打开但组件树空白）。
3. `resolve.dedupe` 收口 `@vue/devtools-kit|core|shared`（否则两端各一套状态，连不上）。
4. `markSourceElements` 的 `root` 取**仓库根**（不是 `ui/`），`sourceLocatorPlugin` 用同一个 `root`。

## 体积

客户端静态文件约 6.5 MB（主 JS gzip 约 942 KB），只在点胶囊时下载；运行期依赖约 50 KB gzip，且只在启用时懒加载；拾取器是一小块，只在点十字准星时下载。未授权用户不会下载任何 devtools chunk。
