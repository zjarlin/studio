# 为什么必须这么接 / 生产可用与不可用

> 从包根 `AGENTS.md` 迁出：四条接线各自漏掉时的症状（实测），以及生产环境里能做到与做不到的事。

- Vue 3 的 renderer 在**模块求值**时就调用 `setDevtoolsHook()`；钩子不存在时事件先压进 `window.__VUE_DEVTOOLS_HOOK_REPLAY__`，**3 秒后清空**。`app:init` 在 `app.mount()` 时发出，晚了就只剩空组件树。
- `__VUE_PROD_DEVTOOLS__` 必须走 `@vitejs/plugin-vue` 的 `features.prodDevtools`。该插件在 `config` 钩子里用 `features?.prodDevtools || parseDefine(define.…) ?? false` 覆盖，手写 `define` 会被它自己的默认值顶掉（同一个坑已记录在 `packages/common/infra-ui/element-picker/README.md`）。
- 传输同时注册两条通道：`iframe`（页内面板，`postMessage`）+ `broadcast`（同源独立窗口，历史用法）。官方客户端自己在 iframe 里选 `preset: 'iframe'`、在顶层窗口选 `preset: 'broadcast'`，页面侧两条都注册就不用猜。
- **顺序硬约束**：`setIframeServerContext(iframe)` 必须在赋 `iframe.src` **之前**。客户端加载后第一件事就是握手，context 为空则消息被静默丢弃（表现：面板打开但组件树空白）。
- `resolve.alias` / `dedupe` 必须把 `@vue/devtools-kit|core|shared` 收口到宿主同一份实例，否则两端各持一套状态，客户端连不上页面。
- 客户端页面全部使用相对路径且用 memory history，部署在任意 `base` 子路径下都能直接打开，不需要服务器 rewrite。

## 生产可用 / 不可用

| 可用 | 不可用（依赖 Vite 服务端） |
| --- | --- |
| 组件树、组件 props / setup 状态 | 点击组件跳转源码（`openInEditor`） |
| Router、Pinia 状态 | Vite Inspect 标签 |
| 组件事件、性能时间线 | dev server 的 HMR 热更新链路 |
| 十字准星元素拾取 → 源码位置 + 复制（`element-picker`） | Vite dev server 的 `/__open-in-editor`（`editorEndpoint: false`） |
| 拾取卡片「在 VS Code 打开」= `vscode://zjarlin.zj-opener/open` 扩展 URI（一次点击开工程 + 定位，见下） | — |
