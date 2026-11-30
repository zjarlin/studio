# tree-kit Agent 使用指南

`@zjarlin/tree-kit` 是 studio 的**树能力底座**：平铺列表转树、树摊平、遍历、查找、过滤、映射、
按 id 摘子树，加一份 `el-tree` / `el-cascader` 的默认字段映射。它是纯函数集合，不是 Cordis 服务，
没有生命周期，也没有任何 I/O。

## 职责边界

- **只有 `shared/` 半边**：零运行时依赖，Node / Bun / 浏览器三边都能直接 import。
  没有 `backend/`、没有 `frontend/`、没有 `pages.ts`、没有 Vue 组件。
- **只做与领域无关的树能力**：认 `id` / `parentId` / `children` 三个字段名（可覆盖），
  不认菜单、部门、租户、权限、路由，也不认识 `field` / `label` 之外的业务语义。
- **模型只到「所有后台树都有的骨架」**：`TreeNode<F, M>` 的骨架是
  `id` / `name` / `parentId?` / `meta?` / `children?`；`status` / `sort` / `type` / `permission`
  这类业务列通过 `F` 平铺进来（`TreeNode<{ status: number }>`），数量不限且保留真实类型。
  **不要**改用 `[key: string]: any`：那会让拼错字段名、子节点漏字段、覆盖 `children`
  全部静默通过。`name` 不能搬进 `meta`：`el-tree` 的 `:props.label` 只单层取值，
  `'meta.name'` 会得到 `undefined`。
- **不做业务判定**：「这个节点能不能选」「父级要排除谁」属于调用方的领域规则。
  本包只提供 `withoutSubtree` 这类机械操作，谁该被排除由调用方算。
- **不提供 Vue 组件**：树组件的渲染、键盘漫游、懒加载都不在这里。
  分栏浏览是 `@zjarlin/finder`，下拉级联是 `@zjarlin/ui-kit` 的 `TreeCascader`。

## 真实依赖入口

- 公共入口（`package.json` 的 `exports`）：`.` 与 `./shared`，都指向 `shared/index.ts`。
- 运行期依赖：**无**。`typescript` 只在 `devDependencies`，供 `bun run typecheck` 使用。
- 仓库内消费一律写包名：`import { listToTree } from '@zjarlin/tree-kit/shared'`。
  不要写跨包深层相对路径，也不要在页面里再抄一份 `handleTree` / `listToTree`。

## 公共 API

| 导出 | 说明 |
| --- | --- |
| `defaultTreeProps` | `el-tree` / `el-cascader` 的默认 `:props`：`children` / `name` / `id` / `leaf`，`emitPath: false` |
| `listToTree(list, fields?)` | 平铺列表转树；父节点缺失、自引用、成环、id 重复都不丢节点 |
| `treeToList(tree, fields?)` | 摊平成层序列表（父先于子），结果不含子节点字段 |
| `eachTree(tree, visit, fields?)` | 深度优先遍历；`visit` 返回 `true` 提前结束 |
| `findNode(tree, predicate, fields?)` | 第一个命中节点，没有则 `undefined` |
| `findNodeAll(tree, predicate, fields?)` | 全部命中节点，按深度优先顺序 |
| `findPath(tree, predicate, fields?)` | 根到第一个命中节点的路径，没有则 `undefined` |
| `findPathAll(tree, predicate, fields?)` | 所有命中的路径数组 |
| `filterTree(tree, keep, fields?)` | 只保留命中节点及其祖先（子节点仍逐个判定） |
| `treeMap(tree, { conversion, children? })` | 每个节点经 `conversion` 换形状后按原层级重组；返回 `undefined` 的节点连子树一起丢弃 |
| `withoutSubtree(tree, id, fields?)` | 按 id 摘掉整棵子树；`id` 为 `null` / `undefined` 时原样返回入参 |
| `TreeFields` | 字段映射类型：`{ id, parentId, children }` |
| `TreeNode<F, M>` | 后台树节点 = 结构骨架 + `F` 里的业务字段**平铺在根上**（交叉类型，不是索引签名）：`{ id, name, parentId?, meta?: M, children? } & F`。子节点同样带 `F`。`name` 必须在顶层（`el-tree` 的 `:props.label` 只做单层取值）。**不是**算法契约——算法只认 `TreeFields` |
| `TreeNodeShape<T, M>` | 上面那个交叉类型的骨架半边，供需要单独引用骨架的场景用 |

字段映射默认值是 `{ id: 'id', parentId: 'parentId', children: 'children' }`。后端返回
`pid` / `upId` 之类时显式传 `{ parentId: 'pid' }`，不要改默认值。

## 最小使用

```ts
import { defaultTreeProps, listToTree, withoutSubtree, type TreeNode } from '@zjarlin/tree-kit/shared'

// 1) 后端给的是平铺列表（id / parentId），树组件要的是嵌套结构。
const tree = ref<TreeNode[]>([])
tree.value = listToTree(await menu.getSimpleMenusList())

// 2) 编辑节点时把自己和整棵子树从「上级候选」里去掉。
const candidates = withoutSubtree(listToTree(rows), editingId)

// 3) 直接喂给 el-tree / el-cascader。
// <el-tree :data="tree" :props="defaultTreeProps" node-key="id" show-checkbox />
```

## 与旧实现的差异（迁移时必读）

这些函数原先在 `@zjarlin/ui-kit` 的 `frontend/utils/tree.ts`（`handleTree` / `defaultProps` /
`eachTree` / `filter` / `treeMap` / `withoutSubtree` …），现已整体搬来并改名：

| 旧 | 新 | 说明 |
| --- | --- | --- |
| `handleTree(data, id?, parentId?, children?)` | `listToTree(list, fields?)` | 位置参数换成对象；默认父字段由 `parentId` 承担 |
| `defaultProps` | `defaultTreeProps` | 值完全一致，改名避免与组件的 `defaultProps` 混淆 |
| `filter(tree, fn, config?)` | `filterTree(tree, keep, fields?)` | 不再与 `Array.prototype.filter` 同名 |
| `listToTree`（旧同名函数） | `listToTree` | 语义修正见下 |
| `treeToList` / `findNode` / `findNodeAll` / `findPath` / `findPathAll` / `treeMap` / `withoutSubtree` | 同名 | 签名由 `any` 收紧为泛型 |
| `eachTree(tree, (node, parentNode) => …)` | `eachTree(tree, (node) => …)` | 回调不再拿 `parentNode`（全仓零使用）；拿到的是原节点引用，不是副本 |

同时**修掉了旧实现的三个坑**，迁移时不要按旧行为写断言：

1. **不再修改入参**。旧 `handleTree` 直接给入参对象挂 `children`，同一份数据调两次就把上一轮的
   子树带进下一轮；现在一律先浅拷贝。
2. **叶子不挂空 `children`**。旧实现给每个节点写 `children: []`，`el-table` / `el-table-v2` 会
   因此画出展开箭头且点开是空的。
3. **不静默丢节点**。父节点缺失、`parentId` 指向自己、成环、id 重复的条目都会作为独立根节点
   保留（成环时按「已经挂在祖先链上就不再挂」处理，不会产生自引用对象图）。

旧文件里另外五个导出**没有迁过来**，因为全仓零调用（`git grep` 在 HEAD 上除 `tree.ts` 自身外无命中）：
`handleTree2`、`checkSelectedNode`、`treeToString`、`treeMapEach`，以及树版 `forEach`（与
`Array.prototype.forEach` 同名，`eachTree` 就是它的替代）。真需要时先写用例再加，不要照抄 `any` 版本。

`treeMap` 还有两处行为变化，迁移时对着调用点复核：

- 子节点字段同时用于读取与写回（不再假设源和目标都是 `children`）；子节点全部被丢弃时不挂空 `children`。
- `conversion` 返回 `undefined` 时**连整棵子树一起丢弃**。旧实现把 `undefined` 折成 `{}` 并保留子节点，
  于是「父级被排除、子列还在」就渲染成一个没有标题的分组列；要保留子列就别在父级返回 `undefined`。
  `ui-kit` 的 `useCrudSchemas` 依赖新语义：`isTable: false` 挂在分组上 = 整组不进表格。

## 生命周期与错误

- 无状态、无生命周期、无连接、无缓存：任何时刻都可以在任意边调用。
- 全部函数**不抛业务异常**：找不到节点返回 `undefined` / `[]`，不做错误映射。
- 全部函数**不修改入参**（`withoutSubtree` 在 `id` 为空时按原引用返回，这是唯一的「不拷贝」分支）。

## 验证

```bash
# 包内（node 22+ 直接跑 .mjs + .ts，不需要构建）
cd studio/packages/common/infra/tree-kit && bun run test        # = node --test 'tests/**/*.test.mjs'
cd studio/packages/common/infra/tree-kit && bun run typecheck   # = tsc --noEmit -p tsconfig.json

# 或在 studio 根统一跑（`bun run test` 的第一环）
cd studio && bun run test:tree-kit
```

消费方回归：`@zjarlin/ui-kit` 的 `useCrudSchemas`、`packages/system/system-user`、
`packages/system/system-tenant` 的页面都直接依赖本包，改公共 API 时一并跑
`cd ui && bun x --no-install vue-tsc --noEmit` 与 `cd ui && bun run test`。

## 不能做的事

- 不要把菜单/部门/租户的字段名（`name`、`parentId`、`menuType`）写死进本包：字段映射必须可传。
- 不要为了「顺手」加 DOM、Vue、Element Plus 依赖：本包要能在 Node 侧和 Bun 侧跑。
- 不要在页面里保留第二份 `handleTree` / `listToTree`：两份副本会立刻漂移，
  而且「谁真的依赖树工具」在 import 头里就看不出来了。
- 不要把「节点能否选」「哪些权限可见」搬进来：那是调用方的策略，本包只做结构变换。
