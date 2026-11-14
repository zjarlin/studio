# 工作台双栏导航（图标栏 + Finder 分栏）

**状态：2026-11-14 实现已写入，尚未在 182 TeamCity 构建/浏览器验收。**

范围：把工作台左侧由「画面 / 图元 / 接口」卡片矩阵改为两级导航——第一级是 `@zjarlin/icon-rail` 的图标栏（三个根），
第二级是 `@zjarlin/column-browser` 的 macOS Finder 分栏。目录由用户任意新建、嵌套、重命名、删除、移动条目；
目录结构只存 `<code>` 引用与目录 id，写在图纸布局的 `layout.explorer` 里，资产库仍是内容和条目的唯一事实源。

负责人：画布（`@owner-canvas`），宿主接线由前端配合。

## 组件与分包

| 包/文件 | 职责 |
| --- | --- |
| `packages/common/icon-rail/` | 竖向图标栏：选中态、键盘漫游、`#icon` 插槽；不认识业务字段 |
| `packages/common/column-browser/` | 分栏浏览：`items` + `path` 受控、键盘、右键事件、`columns.mjs` 纯函数 |
| `packages/biz/scada-ui/src/workspace/explorer-tree.mjs` | 目录树纯模型：规范名、增删改、条目归属、节点生成、删除时提升子项 |
| `packages/biz/scada-ui/src/workspace/WorkspaceExplorer.vue` | 业务包装：三个根、条目映射、右键菜单、新建/改名/移动对话框 |
| `packages/biz/scada-ui/src/workspace/scada-asset-cache.ts` | 分栏与工坊共用一份租户资产缓存，进工作台只发一次整库 GET |

两个通用包不声明任何依赖（与 `canvas-kernel` 一致），Element Plus 与图标库由宿主提供；
`packages/common/*` 不出现画面/图元/接口这类业务名或业务参数。

## 验收命令

在 182 TeamCity 的隔离检出执行（本机只做静态核对）：

```bash
cd ui && npm ci && npm run typecheck && npm test && npm run build
npm run test:workspace-explorer:types
npm run test:workspace-explorer:browser
cd ../studio && corepack pnpm --filter @zjarlin/scada-ui test
node --test packages/biz/scada-ui/src/workspace/explorer-tree.test.mjs
node --test packages/common/column-browser/src/columns.test.mjs
```

浏览器证据写入 `ui/artifacts/workspace-explorer/checks.json` 与 `explorer.png`。当前本机没有这些运行结果，不标记通过。

## 明确不做

- 不做拖拽排序与跨根拖动：移动走右键「移动到目录…」，排序仍按目录创建顺序与资产清单顺序。
- 不做目录级权限与共享：目录是当前租户布局的一部分，不单独授权。
- 不把图元分类做成可改目录：分类来自资产元数据 `content.category`，改名在图元编辑器里进行。
- 不复刻 Finder 的标签色、智能文件夹、缩略图预览。
- 窄屏（≤767px）直接隐藏双栏、退回顶部紧凑页签，不做抽屉式分栏。

## 已写入但未验证的实现要点

- `layout.explorer` 通过既有 `ScadaViewAction` 的 `save-explorer` 动作写回；600ms 尾触发合并连续改名/移动。
- 读取时 `normalizeExplorerTree` 容错：缺字段、重复 id、空目录名都退回默认值，旧布局不会阻塞工作台打开。
- 删除目录只拆组织：直接挂在它下面的条目提升到上一级，指向它的 `placement` 键被删除，不留空串引用。
- 分栏选中与右侧工坊双向对齐：点树里的图元/接口会切页签并高亮对应卡片；打开画面时清空资产选中。
- 分栏路径由「目录链 + 条目节点」组成：外部选中（打开画面、切根）时展开到该条，用户自己点目录不会被打断。
- 树变化只在「当前路径已走不通」时重算：改名、移动保留目录 id，用户正站在那一栏时不会被弹回已打开的画面；删掉当前目录才回落到外部选中。

规格见 [`workspace-column-browser.feature`](./workspace-column-browser.feature)。
