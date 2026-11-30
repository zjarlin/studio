# DevTools Agent 使用指南

## 职责边界

本模块是「生产站点也能打开 Vue DevTools」的唯一实现，供所有 Vue 3 + Vite 管理后台宿主复用。

它只做四件事：

1. `vueDevTools()`：构建期把 `vite-plugin-vue-devtools` 自带的客户端页面拷进 `dist/devtools/`（可选 gzip 预压缩），并校验 `@vitejs/plugin-vue` 的 `features.prodDevtools` 是否开启。
2. `installDevTools()`：运行期注册 `__VUE_DEVTOOLS_GLOBAL_HOOK__` 与 `iframe` / `broadcast` 两条 RPC 通道。钩子必须在这一步装好（启动 3 秒窗口），但**底部悬浮入口默认隐藏**，按浏览器偏好决定显隐。
3. 底部悬浮层本身：胶囊 → 页内 `iframe` 面板；十字准星 → 元素拾取（源码位置卡片落在屏幕中央底部）；右侧 × → 隐藏入口（不拆钩子）。
4. `DevToolsSection.vue`：管理后台「个性化设置」里的一段说明 + 「显示底部入口」开关 + 打开面板按钮。

**不做**：不提供登录态、不注入路由或 Pinia，不改宿主的 `base`、构建产物结构，不注册任何 Vite 专属能力（打开源码、Vite Inspect 在生产环境不存在）。

**但「谁能看」由本包用声明表达**（`frontend/activation.ts` 的 `DEVTOOLS_ACTIVATION`，挂在本包
`./di` 的 `@ActivateWith(...)` 上）。宿主不再写任何判断函数，只加一行依赖：

| 声明 | Spring 等价物 | 作用 |
| --- | --- | --- |
| `properties: devtools.enabled` | `@ConditionalOnProperty` | 运行期配置写成 `false` 才关 |
| `rolesFromConfig: devtools.roles` + `defaultRoles` | `@ConditionalOnExpression` | 默认仅 `super_admin`，可被配置改 |
| `requiresSession` | 无直接等价物 | 没有登录会话就不装（演示模式按平台惯例放行） |

设置页的入口与装配读**同一份** `DEVTOOLS_ACTIVATION`（`./visibility.ts`），所以「插件装了但设置里没入口」不可能发生。

**禁止 `window.open`**：面板必须是**页内**结构。独立窗口既会丢「用户当前看到的页面状态」，又容易被浏览器拦截；官方 dev overlay 也是「页内浮条 + 页内 iframe」。历史版本用 `window.open` 弹出过独立窗口，已删除，不要加回来。

禁止在宿主仓库再复制一份 DevTools 客户端、再手写一遍 hook 注册或另起一套悬浮层/拾取器；有问题改这里。

## 真实依赖入口

- 运行期：`@zjarlin/devtools/runtime`（`frontend/runtime.ts`）。
- 构建期：`@zjarlin/devtools/vite`（`frontend/vite.ts`，Node 侧，含 `node:fs`，**不要**从浏览器入口导入）。
- UI：`@zjarlin/devtools/DevToolsSection.vue`。
- 元素拾取：`@zjarlin/element-picker/browser`（运行期懒加载）与 `/vite`（编译期标记）。本包不复制拾取器实现。
- **唯一声明的内部依赖是 `@zjarlin/element-picker`（`peerDependencies`，`workspace:*`）**：运行期懒加载拾取器、dev 下接管官方检查器都要用它，声明出来才能让 `feature-package-check` 与未来的依赖图看见这条边。代码里仍按**相对源码路径**引用（`../../element-picker/frontend/*.ts`），不改成包名——包名入口指向 `dist/`，那要求先构建拾取器，宿主 `bun install` 后直接跑 dev 会失败。
- 裸依赖（`@vue/devtools-kit`、`@vue/devtools-core`、`vite-plugin-vue-devtools`、`element-plus`、`vue`、`vue-i18n`）全部由宿主提供，本包不声明它们，也不装依赖、不产出 `dist/`（源码直出）。宿主缺 `vite-plugin-vue-devtools` 时构建期只 warning 并跳过客户端拷贝。
- `DevToolsEditorLink` 是 `@zjarlin/element-picker` 的 `EditorLink` 的别名（`import type` + `export type`），**不要在这里重新写一份字段表**。

## 最小使用

```ts
// vite.config.ts（宿主）
import vue from '@vitejs/plugin-vue'
import { vueDevTools as studioDevTools } from '@zjarlin/devtools/vite'
import { markSourceElements, sourceLocatorPlugin } from '@zjarlin/element-picker/vite'

// 位置属性是「仓库内相对路径」，基准必须是仓库根（不是 ui/），否则跨包时指错目录。
const repoRoot = resolve(repoDir, '.')

export default defineConfig({
  plugins: [
    // 必须开启：生产构建默认裁掉 __file / __vueParentComponent，组件树会空。
    vue({
      features: { prodDevtools: true },
      template: { compilerOptions: { nodeTransforms: [markSourceElements({ root: repoRoot })] } }
    }),
    sourceLocatorPlugin({ root: repoRoot, directories: ['ui/src', 'studio/packages'] }),
    studioDevTools()
  ],
  resolve: { dedupe: ['vue', '@vue/devtools-kit', '@vue/devtools-core', '@vue/devtools-shared'] }
})
```

```ts
// ui/src/main.ts（宿主）：必须在 createApp()/mount() 之前完成，且要在页面启动 3 秒内
import { installDevTools } from '@zjarlin/devtools/runtime'

if (devtoolsAllowed()) await installDevTools()
const app = createApp(App)
// …use / mount
```

```vue
<!-- 管理后台「个性化设置」里：说明 + 「显示底部入口」开关 + 打开面板；入口默认隐藏，开关与胶囊上的 × 同源 -->
<DevToolsSection v-if="devtoolsAllowed()" />
```

## 为什么必须这么接

- Vue 3 的 renderer 在**模块求值**时就调用 `setDevtoolsHook()`；钩子不存在时事件先压进 `window.__VUE_DEVTOOLS_HOOK_REPLAY__`，**3 秒后清空**。`app:init` 在 `app.mount()` 时发出，晚了就只剩空组件树。
- `__VUE_PROD_DEVTOOLS__` 必须走 `@vitejs/plugin-vue` 的 `features.prodDevtools`。该插件在 `config` 钩子里用 `features?.prodDevtools || parseDefine(define.…) ?? false` 覆盖，手写 `define` 会被它自己的默认值顶掉（同一个坑已记录在 `packages/common/infra-ui/element-picker/README.md`）。
- 传输同时注册两条通道：`iframe`（页内面板，`postMessage`）+ `broadcast`（同源独立窗口，历史用法）。官方客户端自己在 iframe 里选 `preset: 'iframe'`、在顶层窗口选 `preset: 'broadcast'`，页面侧两条都注册就不用猜。
- **顺序硬约束**：`setIframeServerContext(iframe)` 必须在赋 `iframe.src` **之前**。客户端加载后第一件事就是握手，context 为空则消息被静默丢弃（表现：面板打开但组件树空白）。
- `resolve.alias` / `dedupe` 必须把 `@vue/devtools-kit|core|shared` 收口到宿主同一份实例，否则两端各持一套状态，客户端连不上页面。
- 客户端页面全部使用相对路径且用 memory history，部署在任意 `base` 子路径下都能直接打开，不需要服务器 rewrite。

## 显隐（默认隐藏）

- **默认隐藏**：`installDevTools()` 装好钩子后按浏览器偏好决定是否露出底部胶囊；没有偏好时不露出。生产 DevTools 能看到全部组件状态，入口不该常驻盖住业务内容。
- **两条控制路径同源**：胶囊右侧的 `×` 与「个性化设置 → 开发者工具 → 显示底部入口」都调 `setDevToolsBarVisible()`，不存在第二份状态；`onDevToolsBarChange` 用于同步按钮/开关。
- **偏好按 `base` 隔离**：键为 `zjarlin-devtools-bar:<import.meta.env.BASE_URL>`，同一 origin 上多个管理后台（`/console/`、`/admin/`）互不影响。
- **隐藏不等于卸载**：只给 `.bar` 加 `hidden` 并收起面板，钩子与 RPC 通道保持；再次显示时组件树仍完整（钩子无法二次注入）。
- **打开面板自动显示入口**：`openDevToolsPanel()` / 设置里的「在页面底部打开」会先让胶囊露出来，避免出现「面板在、胶囊不在」而无法收起或拾取。
- 宿主可传 `installDevTools({ initialVisible: true })` 改变**首次访问**的默认值；用户显式隐藏/显示过之后以浏览器偏好为准，宿主不能把选择改回去。

## 悬浮层结构

| 节点 | 位置 | 说明 |
| --- | --- | --- |
| `#zjarlin-devtools-overlay` | `position: fixed` | Shadow DOM 宿主；带 `data-v-inspector-ignore`，官方检查器与自家拾取器都会跳过它 |
| `.bar` | `left: 50%; bottom: 16px; translateX(-50%)` | 胶囊：Vue 图标按钮 + 分隔线 + 十字准星 + 关闭 ×；拾取激活时多一段状态文字；`.bar.hidden` 时整体不显示 |
| `.panel` | `left: 50%; bottom: 58px` | 页内 `iframe#zjarlin-devtools-iframe`，默认 `display: none` |
| 拾取结果卡片 | 屏幕中央底部 | 由拾取器渲染，`cardPosition: 'bottom-center'`，`bottom: 76px` 让开胶囊 |

样式跑在 Shadow DOM 里：宿主的 Element Plus reset / 暗色变量影响不到它，它也不污染页面。层级取 `2147483000` 段：低于浏览器原生选择器浮层，高于业务弹窗。

**坑：Shadow DOM 里的卡片不能被自己当成页面元素拾取。** 结果卡片挂在拾取器自己的 Shadow DOM 里，
而 `Node.contains()` 只沿光 DOM 子树走、穿不过 Shadow 边界：只判 `host.contains(path[0])` 时，
点卡片上的「复制位置」会被重新拾取一遍，并 `stopPropagation()` 吞掉这次点击
（表现：卡片内容变成「该元素没有源码标记」，复制不生效）。判定必须遍历整条 `composedPath()`，
逐层看是否落在自己的宿主节点上。

## 配置与降级

- `installDevTools({ initialVisible: false })` 是默认行为（不传也隐藏）；仅在浏览器里还没有显隐偏好时生效。
- `installDevTools({ enabled: false })` 时**不加载**任何依赖（`@vue/devtools-kit` + core + shared 合计约 50 KB gzip，必须懒加载）。
- 面板 iframe 与拾取器都是**按需懒加载**：不点胶囊不下载客户端，不点十字准星不下载拾取器。
- 未启动钩子时（例如启动瞬间没有权限、后来才切换角色），入口按钮给出「刷新页面后打开」，不抛错。
- 客户端目录找不到（宿主没装 `vite-plugin-vue-devtools`）只 warning 并跳过拷贝，构建不失败。
- 初始化异常一律 `console.warn` 吞掉：排查工具不能拖垮业务页面。
- `import.meta.env.DEV` 下直接返回 `true`：dev server 由 `vite-plugin-vue-devtools` 提供同款底部浮条，本包不叠第二套。

## 生产可用 / 不可用

| 可用 | 不可用（依赖 Vite 服务端） |
| --- | --- |
| 组件树、组件 props / setup 状态 | 点击组件跳转源码（`openInEditor`） |
| Router、Pinia 状态 | Vite Inspect 标签 |
| 组件事件、性能时间线 | dev server 的 HMR 热更新链路 |
| 十字准星元素拾取 → 源码位置 + 复制（`element-picker`） | Vite dev server 的 `/__open-in-editor`（`editorEndpoint: false`） |
| 拾取卡片「在 VS Code 打开」= `vscode://zjarlin.zj-opener/open` 扩展 URI（一次点击开工程 + 定位，见下） | — |

## 生产「在 VS Code 打开」：扩展 URI handler（`editorLink`）

生产站点跑在服务器上，浏览器拿不到本机文件系统，也没有 `/__open-in-editor`。唯一可行通道是编辑器协议，
由宿主通过 `installDevTools({ editorLink })` 传进来（拾取器懒加载时才用到）。

**语义只有一条：永远由当前这台电脑的 VS Code 打开。** 配置里的多条不是「多个目标机器」，
而是同一份仓库的**两处落点**：本地 clone 的工程根，或 Remote-SSH 的远程开发目录
（文件在远程机器上，窗口仍在本地）。`root` 是工程根绝对路径，编辑器再拼相对路径。

```ts
// 宿主：本地 clone 与 Remote-SSH 远程目录是两个不同的 root，各写一条
await installDevTools({
  editorLink: [
    { id: 'local', label: '本地项目路径',
      base: 'vscode://zjarlin.zj-opener/open', root: '/Users/me/proj' },
    { id: 'remote-okm182', label: '远程开发项目路径（okm182）',
      base: 'vscode://zjarlin.zj-opener/open', root: '/opt/app', remote: 'okm182' }
  ],
  viteBase: 'ui'
})
```

`base` 一律是扩展 URI handler（`vscode://zjarlin.zj-opener/open`），远程工程路径额外写 `remote`；
`vscode://file` / `vscode://vscode-remote/...` 这两种**自带**形态仍被 `isEditorProtocolBase()` 识别、
按路径拼接（`editorFolderUrl` / `editorLinkUrl` 的旧行为保留），但它们只能开文件不能设工程根，
生产拾取卡片不要用。

- **多条路径只出一个入口**：卡片上一颗「在 VS Code 打开」+ 一个工程路径选择器（选择器是
  `element-picker` 的 `select.project`）。并排摆 N 颗按钮会让用户猜哪个是正路。
- 文案写「本地项目路径 / 远程开发项目路径」，不要写成「在哪台机器打开」——打开动作始终发生在本机。
- 选过即记住（`localStorage` `zjarlin:editor-project`，按 origin 隔离）：下次默认就走那条。
  **不要**按 `location.hostname` 猜——那只表示页面从哪台机器发出来，与这份代码落在哪个目录无关
  （局域网里 macbook 和 macmini 都用 `192.168.31.151:5179` 访问）。
- `id` 必须稳定（文案会改）；省略时退回 `label`，再退回 `base+root`。

- `root` 是**编辑器那一侧**的工程根绝对路径，与 CI 构建目录无关；数组第一项是点组件链时的默认路径。
- 按钮必须是真实 `<a href>`：Chrome 只承认用户手势驱动的外部协议导航，`window.location.href = 'vscode://…'`
  会被静默丢弃（表现：点了没反应）。组件链里的「点一下跳过去」也用临时 `<a>` + `click()`。
- 第一次点会弹「是否允许打开 Visual Studio Code」，允许后同源不再询问。
- **必须用 VS Code 扩展的 URI handler，不要用 `vscode://file/…`**：自带文件深链只把文件塞进窗口，
  不设资源管理器根目录（左侧「无打开的文件夹」）；而浏览器一次用户手势只允许拉起**一次**外部协议，
  所以「先开工程、再开文件」两步必然被拦。正解是单条
  `vscode://zjarlin.zj-opener/open?root=…&file=…&line=…&column=…[&remote=…]`：
  扩展在**一次**调用里 `vscode.openFolder(forceNewWindow: true)` 再 `reveal` 到行列。
  源码与安装脚本在 `element-picker/opener/`（全平台通用，无原生代码）。
  卡片上因此**只有一颗**「在 VS Code 打开」，不再有「打开工程」按钮。
- 扩展未安装时点击无反应（VS Code 会提示「无法安装扩展」）。卡片对自定义协议显示安装提示，
  别把它当成链接坏了。
- 这一条**不是** Vite 的 `openInEditor`：没有 HMR、没有 Vite Inspect，只负责拉起本机编辑器并在 `行:列` 定位。
  工程根必须由宿主显式给（浏览器侧猜不出「本地项目路径还是远程开发项目路径」）。

## dev 下的「在编辑器打开」：接管官方检查器

dev 由 `vite-plugin-vue-devtools` 提供服务，但它的元素检查器（`__VUE_INSPECTOR__`）请求
`<dev server>/__open-in-editor`——**由跑 vite 的那台机器**拉起编辑器（不是浏览器所在的电脑）。
官方无配置可换（`launchEditor` 只选编辑器命令），所以这里换成浏览器侧协议跳转。

`installDevTools({ editorLink, viteBase })` 在 dev 下自动调用
`element-picker` 的 `installInspectorEditorBridge()`：保留悬停高亮与点选取位置，只把最后一步换成
浏览器侧的编辑器协议深链。两个注意点：

- 这段**不受 `enabled` 影响**：官方检查器在 dev 本来就对所有人生效，我们只是换掉它的最后一步。
- `viteBase` 用来把官方的 `src/x.vue`（相对 dev server 启动目录）换算成仓库相对的 `ui/src/x.vue`；
  换算不靠猜，见 `repoRelativeFromInspector()` 与 `element-picker/frontend/editor-target.test.mjs`。

## 验证

本包无构建产物，验证随宿主执行。需要真实浏览器与完整打包的验证在 182 TeamCity 跑：

```bash
bun install --frozen-lockfile
bun run build
```

产物检查（构建机本地）：

```bash
ls dist/devtools/index.html dist/devtools/version.json
# `__VUE_PROD_DEVTOOLS__` 不能当判据：define 把它替换成 true 后会被 rolling 常量折叠掉，
# 产物里根本不会留下这个标识（实测 dist 与关闭 prodDevtools 的对照构建都是 0 命中）。
# 真正能区分的是它控制的产物：`__file` 的数量级差 50 倍（开=171 文件 / 关=3 文件），
# `__v_cache` 与 `devtoolsRawSetupState` 只在开启时进入 vue runtime。
grep -rl "data-source-loc" dist/assets >/dev/null && echo '元素源码标记仍在'
test "$(grep -rl '__file' dist/assets | wc -l)" -gt 50 && echo "prod devtools 生效（__file 覆盖 $(( $(grep -rl '__file' dist/assets | wc -l) )) 个 chunk）"
test "$(grep -rl '__v_cache' dist/assets | wc -l)" -gt 1 && echo 'vue runtime 的 devtools 探针仍在'
```

真实验收（部署后、公网域名、超管登录），四条都要有证据：

1. 首次打开页面**不出现**胶囊（默认隐藏）；在「个性化设置 → 开发者工具」打开「显示底部入口」后，页面**底部居中**出现胶囊，**没有**新窗口 / 新标签页；刷新后仍显示；点胶囊上的 × 后消失，刷新后仍隐藏；
2. 点胶囊 → **页内**面板出现当前页组件树，选中节点能看到 props/state；
3. 点十字准星 → 点页面元素 → **屏幕中央底部**出现源码位置卡片（`ui/src/…:行:列` 或 `studio/packages/…`），点「复制位置」得到同一串；
4. `Esc` 退出拾取。

没有这四条证据不得宣称「生产可用」。

## 宿主负责的事项

- 角色/开关**不在这里判**：本包 `./di` 的注解已声明（见上表），宿主只加依赖、不做判断。
  要改默认角色，改 `DEVTOOLS_ACTIVATION`；要按部署改，改 `infra_config` 里的 `devtools` 段。
- `resolve.dedupe` 收口 `@vue/devtools-*`；编译期接上 `markSourceElements` / `sourceLocatorPlugin`。
- nginx/网关把 `/devtools/` 当**静态目录**直接服务（正则 `^/(?:.*/)?devtools/` + `try_files $uri =404`），**不要**回落到 SPA 的 `index.html`：回退出的 `index.html` 会让客户端报 `Unexpected token '<'`。
- 站点**不要**给 `/devtools/` 加 `X-Frame-Options` / `frame-ancestors`，否则页内 iframe 打不开。
- 站点对外暴露面：DevTools 能看到全部组件状态，入口必须有权限门控（浮条 / 面板 / 拾取器三者同源，未授权时一个都不挂）。
