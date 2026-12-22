# @zjarlin/element-picker

浏览器里点一下元素就知道它写在哪行源码 —— 类似 Chrome DevTools 的元素检查，但落在**生产站点**上也成立。
Vite + Vue 3 项目的「元素拾取 → 源码定位」独立库，无业务符号，可直接被任意项目依赖。

## 为什么不是 sourcemap

sourcemap 只在 DevTools 里有用：它把「压缩后的 JS 位置」映射回源码，但浏览器里你**拿不到某个
DOM 元素对应哪段 JS**。要回答「这块 DOM 写在哪」，必须在元素自身上留标记。

## 三层

| 入口 | 职责 | 依赖 |
| --- | --- | --- |
| `@zjarlin/element-picker/vite` | 编译期把 `data-source-loc="frontend/x.vue:12:3"` 写进原生元素；把本地 `.vue` 清单注入 HTML | vite, vue/compiler-sfc（peer） |
| `@zjarlin/element-picker/location` | 纯函数：解析位置、找最近的带标记祖先、从 Vue 实例读组件链 | 无 |
| `@zjarlin/element-picker/browser` | Shadow DOM 覆盖层：悬停高亮 + 点击出卡片（位置/组件链/复制/跳编辑器） | 无 |
| `@zjarlin/element-picker/editor-bridge` | 把 dev 下官方 inspector 的「打开编辑器」改走浏览器侧深链 | 无 |
| `opener/`（VS Code 扩展，不随 npm 发布） | 一条 `vscode://zjarlin.zj-opener/open` 链接 = 开工程 + 定位，见下 | vscode |

各层实现互不耦合，可以只用其中一层（例如自己已有拾取 UI，只借 `/vite` 的编译期标记）。

## 接入

```ts
// vite.config.ts
import vue from '@vitejs/plugin-vue'
import { markSourceElements, sourceLocatorPlugin } from '@zjarlin/element-picker/vite'

export default defineConfig({
  plugins: [
    vue({
      // 生产构建默认会把 __file / __vueParentComponent 裁掉，组件链要靠它们。
      // 必须走插件自己的 features 开关：直接 define `__VUE_PROD_DEVTOOLS__`
      // 会被 plugin-vue 的默认值覆盖，产物里根本不会留下这两个属性。
      features: { prodDevtools: true },
      template: { compilerOptions: { nodeTransforms: [markSourceElements()] } },
    }),
    sourceLocatorPlugin(),
  ],
})
```

`features.prodDevtools` 只在**生产构建**下才有区别；开发构建默认保留。

### 兼容 Vite 5（CJS 配置加载器）

Vite 6 起配置文件走 ESM，可以直接 `import` 本包；但 **Vite 5 会把 `vite.config.ts`
当 CommonJS 加载**，纯 ESM 包会在 `require` 阶段报
`ESM file cannot be loaded by require`。本包因此同时产出 ESM 与 CJS：

| 产物 | 路径 | 谁用 |
| --- | --- | --- |
| ESM | `dist/*.js` | Vite 6+、浏览器 |
| CJS | `dist/cjs/*.js`（附 `{"type":"commonjs"}`） | Vite 5 的配置加载器 |

`exports` 用 `import` / `require` 两个条件分发，宿主不需要额外配置，也不需要锁 vite 版本。

入口一律指向 `dist/`（`main` / `module` / `types` / `exports` 同源），**从仓库直接引用前必须先
`bun run build`**。

### `dist/` 被 git 跟踪，因此有两条纪律

本仓是**唯一**跟踪 `dist/` 的包（`studio/.gitignore` 给它开了例外），原因是按**包名**引
`@zjarlin/element-picker/vite` 的消费方解析落到 `dist/`（原消费方 `cli/templates/admin-shell`
已随脚手架 CLI 于 2026-11-14 删除；宿主主仓仍以 `file:` 依赖声明本包），消费方没有为它配
prepare 构建，所以产物必须在仓库里就有。

| 命令 | 作用 |
| --- | --- |
| `bun run build` | 重建 `dist/`（ESM + `.d.ts` + CJS + `dist/cjs/package.json`） |
| `bun run check:dist` | 在临时目录重建一次，与仓库 `dist/` **逐字节**比对；不一致就失败并提示提交 |

- **改了 `frontend/` 就必须 `bun run build` 并一并提交 `dist/`**，否则宿主构建拿到的是新旧混杂的产物。
  `bun run check:dist` 就是这条的机器判定，已接进 `studio` 的 `bun run check`。
- `dist/cjs/package.json`（`{"type":"commonjs"}`）不是手写的：`build.mjs` 产出它。缺了它
  **不会报错** —— Node 会把 `dist/cjs/*.js` 当 ESM 解析，`require()` 得到**空对象**，
  Vite 5 的 CJS 配置加载器拿到的 `sourceLocatorPlugin` 就是 `undefined`，源码标记被静默跳过。
- `npm publish` 前会由 `prepublishOnly` 再构建一次（CI 与手动 `npm publish` 都适用）。

### 与 npm 上的 `0.1.0` 的差异

仓库源码**领先**于 registry 上的 `0.1.0`：`editor-bridge`、`opener/`（VS Code 扩展）、
`Element Picker` 的编辑态接管都还没发布。`package.json` 的版本号仍是 `0.1.0`，
因此**不要**用 `npm i @zjarlin/element-picker` 来获取本仓的编辑态能力 ——
宿主请用 `file:` 依赖或 tsconfig paths 指向源码。

### `root` 取仓库根，不是 `ui/`

位置属性是**仓库内相对路径**。`@vitejs/plugin-vue` 的 transform 与
`sourceLocatorPlugin` 的 `root` 必须指向同一层（通常取 `process.cwd()` 的上一级），
`directories` 再列出要扫的源码目录：

```ts
const repoRoot = resolve(process.cwd(), '..')
markSourceElements({ root: repoRoot })
sourceLocatorPlugin({ root: repoRoot, directories: ['ui/src', 'studio/packages'] })
```

否则卡片给出的是 `frontend/xxx.vue` 这种相对于 `ui/` 的路径，跨包（`studio/packages/**`）时会指错。

```ts
// 任意宿主代码（浏览器端）
import { createSourcePicker } from '@zjarlin/element-picker/browser'

const picker = createSourcePicker({
  root: '/abs/project/root',
  repo: { baseUrl: 'https://github.com/me/repo' },
  onPick: (detail) => console.log(detail.location),   // { file, line, column } | null
})
picker.enable()          // ⌘⇧E / Ctrl⇧E 切换
// picker.destroy()      // 卸载时清掉监听与覆盖层
```

## API

- `/vite`：`markSourceElements(options)`（交给 `@vitejs/plugin-vue` 的 `nodeTransforms`）、`sourceLocatorPlugin(options)`（Vite 插件，注入 `.vue` 清单）。
后者返回结构化的 `SourceLocatorVitePlugin`（`name` + `configResolved` + `transformIndexHtml`），**不 `import type { Plugin } from 'vite'`**：
宿主常常直接引用 `frontend/vite.ts` 源码，而 `studio/` 树下没有 `node_modules/vite`，一 import 就会在宿主的 `vue-tsc` 里报 TS2307。
- `/location`：`parseLocation`、`formatLocation`、`locateAnchor`、`locateElement`、`normalizeFile`、`componentChain`、`choosePrimaryLocation`、`createFileResolver`、`filesNamed`、`instanceProps`，以及 `SOURCE_ATTRIBUTE` / `SourceLocation` / `SourceAnchor` / `ComponentFrame` / `PickedElement` 等类型。
- `/browser`：`createSourcePicker(options)` 返回 `{ enable, disable, toggle, active, destroy }`；`readManifest`、`describePath`、`repoUrl`、`orderEditorLinks` / `rememberEditorProject`（记住上次用的工程路径）、`editorLinkUrl` / `editorFolderUrl`（深链构造）、`isEditorProtocolBase` / `remoteFromBase`（区分编辑器自带协议与扩展处理器）也被导出。
- `/editor-bridge`：`installInspectorEditorBridge({ editorLink, viteBase })` —— 把官方 `vite-plugin-vue-inspector` 的「打开编辑器」从 dev server 侧换到浏览器侧。

`createSourcePicker` 的选项（`SourcePickerOptions`）：

| 选项 | 默认 | 说明 |
| --- | --- | --- |
| `hotkey` | `'mod+shift+e'` | 切换快捷键；传 `null` 关闭 |
| `files` | 读注入 HTML 的清单 | 本地 `.vue` 清单来源 |
| `repo` | — | `{ baseUrl, branch }`，给了就多一个「在仓库查看」 |
| `editorEndpoint` | `'/__open-in-editor'` | Vite dev server 端点；传 `false` 关闭「在编辑器打开」 |
| `editorLink` | — | 编辑器协议深链（生产唯一可行的「用本机 VS Code 打开」方式），单个或数组；数组时只出一个按钮 + 工程路径选择器 |
| `onPick` / `onChange` | — | 选中 / 激活状态回调 |
| `describePage` | — | 宿主补一句「这一页来自哪份 schema」 |
| `labels` | 中文 | 覆盖卡片文案（便于 i18n） |
| `cardPosition` | `'bottom-right'` | 结果卡片位置；`'bottom-center'` 落在屏幕中央底部，与底部居中悬浮入口同轴 |
| `ignore` | — | CSS 选择器：命中这些元素（含事件路径上的祖先）的指针事件一律忽略。宿主自己的悬浮条靠它不被误当作「拾取了一个元素」 |

## 约定

- 只标 **原生元素**：`<el-button>` 这类组件不标（多根组件会丢属性、属性会透传到第三方 DOM），
  它们的来源由组件链回答。所以悬停组件标签时，提示条给的是**最近原生祖先**的行列，
  并用 `↑div` 前缀说明这个行列属于哪个标签——它不是被悬停那个组件自己的位置。
- 属性值是**仓库内相对路径**，所以生产构建、压缩、分块都不影响；`line:column` 是 1 基。
- 生产构建的 `__file` 只是 basename，`componentChain` 用清单还原目录；同名文件会给出候选而不是猜一个。
- 标记（仓库根）、清单（`process.cwd()`）、`__file`（basename）可能落在不同基准上：`choosePrimaryLocation`
  按路径后缀认「同一份文件」，不会因为基准不同把精确行列丢成 `file:1:1`。
- 生产站点上 `/__open-in-editor` 不存在，拾取器会**先探测再显示**按钮（不可用就只保留「复制位置」）。
- 动态创建的 DOM（弹窗、`v-html`）没有标记，卡片会明说「没有源码标记」，不瞎猜位置。

## dev 下也要打开「我这台机器的 VS Code」

官方 `vite-plugin-vue-inspector` / Vue DevTools 的「在编辑器打开」都是
`fetch('<dev server>/__open-in-editor?file=…')`。**这个请求由跑 dev server 的那台机器处理**，
于是由它拉起编辑器：浏览器在笔记本上、dev server 在 mac mini 上时，打开的是 mac mini 的 VS Code。
官方没有开关能改这一点（`launchEditor` 只决定用哪个编辑器命令，不决定在哪台机器）。

`installInspectorEditorBridge()` 把官方检查器的最后一步换掉，其余交互（悬停高亮、点选取位置）
全部保留：拿到 `file:line:column` 后，改用**浏览器侧**的编辑器协议深链，由浏览器所在的机器接收。

```ts
import { installInspectorEditorBridge } from '@zjarlin/element-picker/browser'

// 必须在官方 overlay 挂上 __VUE_INSPECTOR__ 之后调用；函数内部会轮询等待，重复调用幂等。
installInspectorEditorBridge({
  editorLink: [
    { id: 'remote-macmini', base: 'vscode://vscode-remote/ssh-remote+macmini', root: '/repo' },
    { id: 'local', base: 'vscode://file', root: '/repo' },
  ],
  // dev server 启动目录在仓库内的相对路径；本仓恒为 ui（`ui/src/x.vue` ↔ `frontend/x.vue`）
  viteBase: 'ui',
})
```

`@zjarlin/devtools` 的 `installDevTools({ editorLink, viteBase })` 在 dev 下会自动装上它，
宿主不必单独调用。

## 生产环境「在 VS Code 打开」：扩展 URI handler

线上产物跑在服务器上，浏览器**拿不到本地文件系统**，也没有 Vite 的 `/__open-in-editor`。
唯一可行的通道是编辑器协议。但 VS Code 自带的两种形态都**不能设工作区根**：

```
vscode://file/Users/me/proj/ui/src/App.vue:12:3                     # 只开文件，左侧「无打开的文件夹」
vscode://vscode-remote/ssh-remote+okm182/opt/.../App.vue:12:3       # 同上
```

而浏览器**一次用户手势只允许拉起一次**外部协议，所以「先开工程、再点文件」两步必然被拦。
正解是让一个扩展在一次调用里做完两件事 —— `opener/` 目录里的 `zjarlin.zj-opener`：

```
vscode://zjarlin.zj-opener/open?root=/Users/me/proj&file=ui/src/App.vue&line=12&column=3
vscode://zjarlin.zj-opener/open?root=/opt/.../<repo>&file=ui/src/App.vue&line=12&column=3&remote=okm182
```

语义：**永远是当前这台电脑的 VS Code 打开**。两条配置不是「两台机器」，而是同一份仓库的
两处落点 —— 本地 clone 的工程根，和 Remote-SSH 的远程开发目录（文件在服务器上，窗口仍在本机）。

```ts
createSourcePicker({
  editorEndpoint: false,
  editorLink: [
    { label: '本地项目路径', base: 'vscode://zjarlin.zj-opener/open', root: '/Users/me/proj' },
    {
      label: '远程开发项目路径（okm182）',
      base: 'vscode://zjarlin.zj-opener/open',
      root: '/opt/.../<repo>',
      remote: 'okm182'
    }
  ]
})
```

要点：

- 每台开发机装一次扩展：`studio/packages/common/infra-ui/element-picker/opener/install.sh`（macOS/Linux）
  或 `code --install-extension zj-opener-<ver>.vsix`（Windows）。全平台同一份扩展，
  不含任何原生代码。Remote-SSH 在**本地** VS Code 装。
- 卡片上**只有一颗**「在 VS Code 打开」+ 工程路径选择器；没有「打开工程」按钮。扩展未安装时
  卡片会显示安装提示，别把它当成链接坏了。
- 文案写「本地项目路径 / 远程开发项目路径」，不要写「在哪台机器打开」——打开动作始终发生在**这台电脑**。
- `root` 必须是**编辑器那一侧**的工程根绝对路径，与构建机（CI 目录）无关。所以本地 clone 和
  Remote-SSH 的远程目录要各写一条，不能互推；数组里第一项是「点组件链」时的默认路径。
  远程路径必须显式写 `remote`（自定义协议的 `base` 里没有主机信息）。
- 按钮是真实 `<a href>`，不是 `window.location.href = …`：Chrome 只承认用户手势驱动的外部协议导航，
  脚本赋值会被静默丢弃（表现：点了没反应）。第一次点会弹「是否允许打开 Visual Studio Code」，
  允许后同源不再询问。
- 中文目录、空格、`#` / `?` 都由 `URLSearchParams` 处理，扩展侧还原。
- 扩展行为：工程已开 → 只定位不动窗口；未开 → `openFolder(forceNewWindow: true)` 开新窗口，
  新窗口激活后消费 pending 并定位（不能用 `updateWorkspaceFolders()`，那会 reload 窗口）。
- `base` 写 `vscode://file` / `vscode://vscode-remote/...` 仍然支持（`isEditorProtocolBase()`
  识别后按路径拼接，`editorLinkUrl` / `editorFolderUrl` 的老行为），但那只开文件不设工程根。
- 这套只解决「打开工程并定位行列」，不提供 HMR、Vite Inspect 或 dev server 的 openInEditor。

## 开发

```bash
bun install
bun run typecheck      # tsc --noEmit
bun run build          # node scripts/build.mjs：产出 dist/（ESM + .d.ts + CJS）
bun run check:dist     # 改了 frontend 却没重建 dist 时失败（CI 用同一条）
node --test frontend/editor-target.test.mjs   # 路径换算与默认工程路径选择的纯函数测试
bun pm pack --dry-run   # 检查发布内容：dist + frontend + README/LICENSE
```

## 发布

走 GitHub Actions OIDC Trusted Publishing（不使用任何长期 token、不手输 OTP）。

一次性前置（在本机终端、需要 npm 2FA；`npm trust` 要求 `npm@^11.15.0`）：

```bash
# 包必须先存在于 registry（首次发布见下），npm trust 才能在它上面挂信任关系
npx --yes npm@11.15 trust github @zjarlin/element-picker \
  --file publish-npm.yml --repo zjarlin/element-picker --allow-publish -y
```

之后推 `v*` tag（或手动 `workflow_dispatch`）即由 CI 发布；首次发布的 2 天窗口内必须完成一次成功发布，
否则信任关系过期需重建。
