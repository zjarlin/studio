# 工作台双栏导航（图标栏 + Finder 分栏）

**状态：2026-11-15 已在 182 隔离检出完成构建与浏览器验收（typecheck+build、150 条全量单测、探索器类型检查、浏览器 10/10、两个纯函数测试），未 push、未部署。**

范围：把工作台左侧由「画面 / 图元 / 接口」卡片矩阵改为两级导航——第一级是 `@zjarlin/icon-rail` 的图标栏（三个根），
第二级是 `@zjarlin/finder` 的 macOS Finder 分栏。目录由用户任意新建、嵌套、重命名、删除、移动条目；
目录结构只存 `<code>` 引用与目录 id，写在图纸布局的 `layout.explorer` 里，资产库仍是内容和条目的唯一事实源。

负责人：画布（`@owner-canvas`），宿主接线由前端配合。

## 组件与分包

| 包/文件 | 职责 |
| --- | --- |
| `packages/common/components/icon-rail/` | 竖向图标栏：选中态、键盘漫游、`#icon` 插槽；不认识业务字段 |
| `packages/common/components/finder/` | 分栏浏览：`items` + `path` 受控、键盘、右键事件、`columns.mjs` 纯函数 |
| `packages/biz/scada/scada-ui/frontend/workspace/explorer-tree.mjs` | 目录树纯模型：规范名、增删改、条目归属、节点生成、删除时提升子项 |
| `packages/biz/scada/scada-ui/frontend/workspace/WorkspaceExplorer.vue` | 业务包装：三个根、条目映射、右键菜单、新建/改名/移动对话框 |
| `packages/biz/scada/scada-host/frontend/workspace/scada-asset-cache.ts` | 分栏与工坊共用一份租户资产缓存，进工作台只发一次整库 GET |

两个通用包不声明任何依赖（与 `canvas-kernel` 一致），Element Plus 与图标库由宿主提供；
`packages/common/*` 不出现画面/图元/接口这类业务名或业务参数。

## 验收命令

下列完整流水线在 182 TeamCity 的隔离检出执行（含 `npm ci`、生产打包与浏览器用例）：

```bash
cd ui && npm ci && npm run typecheck && npm test && npm run build
npm run test:workspace-explorer:types
npm run test:workspace-explorer:browser
cd ../studio && corepack pnpm --filter @zjarlin/scada-ui test
node --test studio/packages/biz/scada-ui/tests/explorer-tree.test.mjs
node --test packages/common/components/finder/tests/columns.test.mjs
```

### 验收结果（2026-11-15，182 隔离检出）

环境：`okm182-lan` 的 `/root/ci/wt-accept-20261115/build/ui`（本轮源码的 rsync 副本），
Node v22.23.3 / npm 10.9.9，Chrome `156.0.8078.47`（headless，经 `xvfb-run -a`），
验收脚本 `ui/scripts/verify-workspace-explorer.mjs` sha256 `3446f087a6390ebe326e847db6152bf676549cd427520099293a875c498ce4c9`。

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型与构建 | `npm run build`（脚本内含 `vue-tsc --noEmit` 两次 + `vite build`） | EXIT=0，`ui/dist` 产出 |
| 全量单测 | `npm test`（`node --test`，含 `finder`、`icon-rail`、`ui-kit` 等） | 150 pass / 0 fail |
| 探索器类型 | `npm run test:workspace-explorer:types` | EXIT=0 |
| 探索器浏览器 | `xvfb-run -a npm run test:workspace-explorer:browser` | 10/10 PASS，EXIT=0 |
| 目录树纯函数 | `node --test studio/packages/biz/scada-ui/tests/explorer-tree.test.mjs` | 16/16 pass |
| 分栏纯函数 | `node --test packages/common/components/finder/tests/columns.test.mjs` | 15/15 pass |

浏览器证据：`build/ui/artifacts/workspace-explorer/{checks.json,explorer.png}`，`checks.json` 里 10 条 `passed: true`、`errors: []`；
运行日志在 `/root/ci/wt-accept-20261115/logs/{ui-test,workspace-explorer}-20261115.log`，构建日志 `/tmp/wt-build-20261115-api4.log`。

**覆盖面上限**：浏览器用例装配的是独立验收页（`ui/scripts/workspace-explorer/index.html`），只挂 `WorkspaceExplorer`、
把宿主事件收进 `Probe`，**不连后端**。它证明的是目录增删改/嵌套、条目移动、整棵树回传、页签与选中双向对齐、
禁用画面拒绝选中；不证明 `save-explorer` 真正落库、租户隔离与真实资产库联动，也不触发 600ms 尾触发合并。
这些属于 `useProjectWorkspace.ts` 与后端接口的范围，需要隔离栈验收，不能由本用例代替。

### 为跑通用例改的三处（只动验收脚本）

1. `resolve.dedupe` 增加 `element-plus` 与 `@element-plus/icons-vue`：两个通用包不声明依赖、由宿主提供，
   不 dedupe 时 Vite 从 `WorkspaceExplorer.vue` 所在目录向上解析失败（`Failed to resolve import "@element-plus/icons-vue"`）。
2. `rail('接口')` → `rail('接口库')`：图标栏文案来自 `scada.workshopApis`，实际渲染是「接口库」。
3. 历史画面 `views:v3` 带 `aria-disabled`，Playwright 默认拒绝点击；改用 `click({ force: true })` 真发一次点击，
   验证的是「组件自己拒绝选中」，而不是「元素点不到」。

## 明确不做

- 不做拖拽排序与跨根拖动：移动走右键「移动到目录…」，排序仍按目录创建顺序与资产清单顺序。
- 不做目录级权限与共享：目录是当前租户布局的一部分，不单独授权。
- 不把图元分类做成可改目录：分类来自资产元数据 `content.category`，改名在图元编辑器里进行。
- 不复刻 Finder 的标签色、智能文件夹、缩略图预览。
- 窄屏（≤767px）直接隐藏双栏、退回顶部紧凑页签，不做抽屉式分栏。

## 实现要点与覆盖边界

- `layout.explorer` 通过既有 `ScadaViewAction` 的 `save-explorer` 动作写回；600ms 尾触发合并连续改名/移动。
- 读取时 `normalizeExplorerTree` 容错：缺字段、重复 id、空目录名都退回默认值，旧布局不会阻塞工作台打开。
- 删除目录只拆组织：直接挂在它下面的条目提升到上一级，指向它的 `placement` 键被删除，不留空串引用。
- 分栏选中与右侧工坊双向对齐：点树里的图元/接口会切页签并高亮对应卡片；打开画面时清空资产选中。
- 分栏路径由「目录链 + 条目节点」组成：外部选中（打开画面、切根）时展开到该条，用户自己点目录不会被打断。
- 树变化只在「当前路径已走不通」时重算：改名、移动保留目录 id，用户正站在那一栏时不会被弹回已打开的画面；删掉当前目录才回落到外部选中。
- 上述「整棵树回传」「路径重算不打断」由浏览器用例覆盖；600ms 尾触发与卸载 flush 由
  `useProjectWorkspace.ts` 的定时器实现，纯函数测试不覆盖，浏览器用例也不发网络写回。

规格见 [`workspace-column-browser.feature`](./workspace-column-browser.feature)。

## 归档（2026-11-26）

- **基线提交**：`f65eb9ee`（2026-11-18，`WorkspaceExplorer.vue` / `explorer-tree.mjs` 首次入库）；
  目录搬迁到 `packages/biz/scada/scada-ui/` 与 `packages/common/components/finder/` 的提交是 `3c98d87f`（2026-11-25）。
- **归档判据**：本主题约定的三件事（图标栏一级导航、Finder 分栏二级导航、目录结构随图纸布局落库）全部完成，
  2026-11-15 在 182 隔离检出 `/root/ci/wt-accept-20261115/build/ui` 留下可复现证据：
  `npm run build`（含两遍 `vue-tsc` + `vite build`）EXIT=0、`npm test` 150 pass / 0 fail、
  探索器类型检查 EXIT=0、浏览器 10/10 PASS、目录树纯函数 16/16、分栏纯函数 15/15。
- **残留（不在本主题约定范围内，已由规格「明确不做」排除）**：
  1. 未部署到公网 —— 归档只覆盖隔离检出的验收，不等于生产发布；
  2. 浏览器用例装的是独立验收页、不连后端，因此「`save-explorer` 真正落库 / 租户隔离 / 600ms 尾触发合并」
     属 `useProjectWorkspace.ts` 与后端接口的范围，不由本次用例证明；
  3. 拖拽排序、目录级权限、图元分类可改目录、Finder 标签色与缩略图、窄屏抽屉式分栏，规格已明确不做。
- **回看入口**：浏览器脚本 `ui/scripts/verify-workspace-explorer.mjs`，纯函数用例
  `studio/packages/biz/scada/scada-ui/tests/explorer-tree.test.mjs` 与
  `studio/packages/common/components/finder/tests/columns.test.mjs`，均可随时重跑。

## 追加：进入画面时折起目录栏（2026-11-26）

归档后的一个回归点：工作台进入画布（`tool=drawing`）后，第二级 Finder 分栏仍占着
`clamp(240px, 30vw, 460px)`，1440 宽的图纸被压到六七成才能整张看完。

改法（`WorkspaceExplorer.vue`，只动组件内部状态，宿主无新属性）：

- 折叠态 = 只留图标栏（68px）+ 顶部折叠按钮；展开/收起都在同一个按钮上，不另造第二个入口。
- 进入画布（`tool` 变 `drawing`，含深链接首帧）自动折起；回到集合页自动展开；画布内换画面（`selectedViewId` 变化）重新折起。
- 收起时点图标栏会先展开再切根（同根同页签时工具不变，否则「点了没变化」）。
- 宽度规则留在 `ProjectWorkspace.css` 的 `.workspace-explorer`；组件用 `.workspace-explorer.is-collapsed { width: auto }`（0,3,0）覆盖父级 `[data-v]`（0,2,0），因此折叠态宽度由内容决定。

证据：`ui/scripts/verify-workspace-explorer.mjs` 扩到 **12/12 PASS**（新增「进入画面自动折起」「画布内换画面重新折起、可再展开」两条），
`vue-tsc -p scripts/workspace-explorer/tsconfig.json` EXIT=0，截图
`ui/artifacts/workspace-explorer/{explorer.png,explorer-collapsed.png}`、`checks.json` 12 条 `passed: true`、`errors: []`。
验收页同时补了 `@scada-host` / `@zjarlin/finder` / `@zjarlin/icon-rail` 三条源码别名 —— 脚本是 `configFile: false`，
缺了它们整个页面白屏（表现为「图标栏 0 项」）。

## 反转：不再进入画面就折起（2026-12-03）

上一节的做法在真实使用里被用户否掉了（原话「点完画面，不要自动收起来目录」）：用户按目录
一张张点画面时，每点一张分栏就自己合上，得再点一次折叠按钮才能挑下一张 —— 收集画面这一屏
的「画布尽量宽」抵不过「目录一直关着」的代价。

现行规则：**折叠与否只由图标栏顶部的折叠按钮决定**。工具切换、画面选中、深链接进入画布都不再
改动折叠态；「模型素材」根没有目录树，仍然只留图标栏，离开时回到用户原来的选择。
实现是删掉 `inCanvas()` 与三个 watcher（`tool` / `treesless` / `selectedViewId`），
`collapsed` 退化成一次点击的局部状态。证据：`ui/scripts/verify-workspace-explorer.mjs`
15/15 PASS，其中两条改为「进入画面不自动折起」「画布内换画面仍展开、折叠按钮可手动收起/展开」。

## 追加：分栏里单击图元就打开编辑器（2026-12-03）

同一轮反馈里还有一句「点图元，要能弹出编辑」。此前在分栏里点一条图元只做两件事：
切到「图元工坊」页签、把右侧那张卡片高亮；编辑器要再点一次卡片或右下角那个 10px 的
「编辑」小字才会出来。而同一屏里点一张画面是**直接进画布**的 —— 同一个目录里两种
单击语义，用户点图元时会以为「点了没反应」。

现行规则：**单击一条图元即打开 `SymbolEditorDialog`**，与画布上点节点弹属性面板同一语义。
实现要点（都在 `scada-ui` / `scada-symbols` 两个包内，宿主无新配置）：

- `WorkspaceExplorer` 新增 `openSymbol(code)` 事件，挂在分栏行的 `click` 上而不是 `select`：
  `Finder` 在选中没有变化时不再发 `select`，用户关掉编辑器再点同一条会静默无反应。
  `open`（双击 / Enter）也只发这一条，因此双击不会并排开出两个对话框。
- 宿主（`ProjectWorkspace`）把它翻译成 `{ code, seq }` 传给 `WorkshopPanel` →
  `GlobalSymbolLibrary` → `ProjectSymbolLibrary`。带自增序号而不是只有标识，是为了让
  「同一条再点一次」也能重新打开；工坊处理完回 `opened` 让宿主清空请求，
  于是换工具再回来（组件重挂载）不会凭空再弹一次。
- 图元清单是异步来的：`ProjectSymbolLibrary` 的监听里带 `symbols`，而 `GlobalSymbolLibrary`
  在清单就绪前不挂载它 —— 请求先作为 prop 停在上游，清单到齐、组件挂载时立刻消费。
  所以「切到别的工具再回来、分栏已从缓存里立刻有行、工坊还在重新拉清单」这段窗口里点条目
  也不会丢：请求等着，不是被空列表吞掉。去掉上游那一条 `:open-symbol` 透传，这条就红。
- 「切到图元工坊」这一步与分栏的 `select-tool` 共用同一个 Promise（`ensureWorkshop`）：
  同一次点击的两条路径各自调 `changeTool` 会弹两次未保存确认，而 `confirmReload()` 有
  互斥，第二次直接返回 false，后一条路径会静默什么都不做。
- 编辑器已经开在同一条图元上时不再重开：双击会连发多条请求，重开等于把用户刚改的
  草稿按库里的旧内容重置（症状是「刚打的字自己没了」）。

证据：

| 用例 | 结果 |
| --- | --- |
| `ui/scripts/verify-workshop-symbols.mjs`（真实 `WorkshopPanel` + 真实 `WorkspaceExplorer`） | 8/8 PASS，新增「点分栏里的图元：弹出这条图元的编辑器」（含「关掉再点同一条」「重复请求不改草稿」「换一条则对话框换成新图元」）与「图元清单重新加载期间点条目：请求不丢」（清单延迟 1.5s，断开上游透传即变红） |
| `ui/scripts/verify-workspace-explorer.mjs` | 15/15 PASS，「点条目把选中、页签与『打开编辑器』都发出去」含「再点同一行仍要发打开请求」 |
| `ui/scripts/verify-symbol-library.mjs` / `verify-symbol-paging.mjs` | 8/8、17/17 PASS（回归） |
| 真实环境（182 dev 后端 + 租户 2002） | 单击目录里的图元 → 弹「编辑全局图元」，标识/名称/分类正确；关掉再点仍能重开；双击只出一个对话框；带未保存修改时切工坊只弹一次确认；左侧目录始终展开 |

截图：`ui/artifacts/workshop-symbols/{3-selected.png,6-explorer-open-editor.png}`。

