# @zjarlin/tree-kit

与领域无关的树能力：平铺列表转树、树摊平、遍历、查找、过滤、映射、按 id 摘子树，
外加一份 `el-tree` / `el-cascader` 的默认字段映射。纯函数、零运行时依赖，
Node / Bun / 浏览器三边都能直接 import。维护与扩展规则见 [AGENTS.md](./AGENTS.md)。

## 为什么单独成包

这些函数原先住在 `@zjarlin/ui-kit/frontend/utils/tree.ts`，被 9 个页面与 ui-kit 自己的
`useCrudSchemas` 共用。放在 ui-kit 里有三个具体问题：

- **依赖方向错位**：`system/*` 页面要拼树，却被迫依赖整个 UI 组件库（连带它的 peer 依赖集）。
  树变换是零依赖的纯逻辑，不该被绑在 Vue / Element Plus 上。
- **旧实现有静默缺陷**：`handleTree` 直接修改入参、给叶子挂 `children: []`、父节点缺失的条目
  直接消失。三处都只在运行期表现为「树少一层」或「点了展开没反应」，类型检查看不出来。
- **测试落不下**：`any` 签名 + 混在 UI 包里，断言只能靠页面手测。

因此按仓库约定落成 `packages/common/<domain>-kit`：纯函数、零运行时依赖、自带 AGENTS / README / 测试。

## 公共 API

| 子路径 | 导出 | 说明 |
| --- | --- | --- |
| `.`、`./shared` | `listToTree(list, fields?)` | 平铺列表转树；脏数据（父缺失、自引用、成环、id 重复）都不丢节点 |
| `.`、`./shared` | `treeToList(tree, fields?)` | 摊平成层序列表，父节点总在子节点之前 |
| `.`、`./shared` | `eachTree(tree, visit, fields?)` | 深度优先遍历；`visit` 拿得到 `{ parent, depth }`，返回 `true` 提前结束 |
| `.`、`./shared` | `findNode` / `findNodeAll` | 按谓词找节点（无命中返回 `undefined` / `[]`） |
| `.`、`./shared` | `findPath` / `findPathAll` | 根到命中的路径（面包屑） |
| `.`、`./shared` | `filterTree(tree, keep, fields?)` | 只保留命中节点及其祖先 |
| `.`、`./shared` | `treeMap(tree, { conversion, children? })` | 换形状并保留层级；返回 `undefined` 的节点连子树一起丢弃 |
| `.`、`./shared` | `findParentId(tree, id, fields?)` | 直接上级的 id（不是整条路径）；根与找不到都回 `undefined` |
| `.`、`./shared` | `withoutSubtree(tree, id, fields?)` | 编辑时排除自身与整棵子树（全部节点浅拷贝） |
| `.`、`./shared` | `removeNode(tree, id, fields?)` | 同上，但**未命中的兄弟保持原引用**；找不到时返回入参本身 |
| `.`、`./shared` | `dropUnreachable(rows, fields?)` | 丢掉「从任何根都到不了」的行（环及挂在环上的），孤儿留下 |
| `.`、`./shared` | `defaultTreeProps` | `el-tree` / `el-cascader` 的默认 `:props` |
| `.`、`./shared` | `TreeNode<F, M>`（类型） | 后台树节点 = 骨架 + `F` 业务字段平铺（交叉类型）。`TreeNode<{ status: number }>` 的节点根上就有 `status`，子节点同样带；`name` 留顶层（`el-tree` 的 `:props.label` 不支持点号路径）；算法本身仍只认 `TreeFields` |
| `.`、`./shared` | `TreeNodeShape<T, M>`（类型） | 上述交叉类型的骨架半边 |

```ts
import { defaultTreeProps, listToTree, withoutSubtree, type TreeNode } from '@zjarlin/tree-kit/shared'

// 后端平铺列表 → 嵌套树；字段名不同就显式传映射。
const tree: TreeNode[] = listToTree(rows, { parentId: 'pid' })

// 编辑节点时把自己和整棵子树从候选上级里去掉。
const candidates = withoutSubtree(tree, editingId)

// <el-tree :data="candidates" :props="defaultTreeProps" node-key="id" />
```

默认字段映射是 `{ id: 'id', parentId: 'parentId', children: 'children' }`；
`treeMap` 的 `children` 同时用于读取与写回，换键前先摊平再重建。`conversion` 返回 `undefined`
表示「这个节点连同子树都不输出」——需要保留子列时，请让父级返回一个对象。

## `dropUnreachable`：与「绝不丢节点」相反的那一半

`listToTree` 的契约是**不丢节点**：父缺失、自引用、成环、id 重复的条目都当根保留。
但后端的菜单 / 部门 / 地区三棵树要对齐 Kotlin 的 `filter { parentId == 0 || ids.contains(parentId) }`，
那条 filter 的语义是环上的节点**整组消失**（`dept-hierarchy.test.ts` 把「消失」固定成契约）。
两条口径都对，但方向相反，所以显式分成两个函数：

| | 父缺失（孤儿） | 成环 / 挂在环上 |
| --- | --- | --- |
| `listToTree` | 当根保留 | 补成根（不丢） |
| `dropUnreachable` + `listToTree` | 当根保留 | 整组丢弃 |

区分靠真按 `parentId` 往上爬到根（能爬到就留），判环靠 `seen` 而不是遍历次数上限——
`parent_id` 没有外键约束，历史数据里的环长度不确定。

## 调用方的三条固定姿势

后端把平铺行变成"对齐 Kotlin 的树"，套路固定，照抄即可：

```ts
// 1) '0' 与 null 都是「挂到根」：tree-kit 不认这条业务约定，先归一成 null。
//    但 parentId 本身是线格式的一部分，建完树要贴回原值（下面第 3 步）。
const originalParentId = new Map<string, string | null>()
const normalized = rows.map((row) => {
  originalParentId.set(row.id, row.parentId)
  return row.parentId === '0' ? { ...row, parentId: null } : row
})

// 2) 去掉不可达（环），再建树；keyword 是剪枝不是过滤。
const tree = listToTree(dropUnreachable(normalized))
const kept = keyword === null ? tree : filterTree(tree, (row) => row.name.includes(keyword))

// 3) 出口补线格式：叶子必须带 children: []（Kotlin 的 children 是空集合而非缺键）。
const nodes = treeMap(kept, {
  conversion: (row) => ({ ...row, parentId: originalParentId.get(row.id) ?? row.parentId, children: [] })
})
```

数据库列名是 `parent_id` 时记得传字段映射 `listToTree(rows, { parentId: 'parent_id' })`——
默认只认 `parentId`，传漏了不会报错，只会得到一棵「全是根」的树。

## 与相邻模块的分工

| 场景 | 用哪个 | 为什么 |
| --- | --- | --- |
| 平铺列表 ↔ 树、遍历、查找、摘子树 | 本包 | 零依赖，页面与 Node 侧都能用 |
| 树形下拉（级联、回显完整路径） | `@zjarlin/ui-kit` 的 `TreeCascader` | 那是组件，负责交互与渲染 |
| Finder 式分栏浏览 | `@zjarlin/finder` | 组件 + 键盘漫游，不是结构变换 |
| 通用类型判断（`isObject` / `isString`） | `@zjarlin/ui-kit` | UI 工具集，与本包的树语义无关 |
| JSON 解析与 `$` 指令键剥离 | `@zjarlin/json-kit` | 同族 `<domain>-kit`，不要互相搬函数 |

## 从 ui-kit 迁移

旧调用点是 `@ui-kit/utils/tree`，改名对照见 [AGENTS.md](./AGENTS.md#与旧实现的差异迁移时必读)：
`handleTree` → `listToTree`、`defaultProps` → `defaultTreeProps`、`filter` → `filterTree`。
迁移同时修掉了「改入参」「叶子挂空 `children`」「静默丢节点」三个缺陷，旧断言不能直接照搬。

旧文件里的 `handleTree2` / `checkSelectedNode` / `treeToString` / `treeMapEach` / 树版 `forEach`
**没有迁过来**：它们在 HEAD 上除自身外零调用，属于随包一起消失的死代码。

## 验证

```bash
cd studio/packages/common/infra/tree-kit && bun run test        # node --test 'tests/**/*.test.mjs'
cd studio/packages/common/infra/tree-kit && bun run typecheck   # tsc --noEmit -p tsconfig.json
cd studio && bun run test:tree-kit
```

用例 38 条（含 `dropUnreachable` 的孤儿/环/长链/不改入参，`eachTree` 的上下文，`removeNode` 的引用保持）。
消费方（ui-kit 的 `useCrudSchemas`、system-user / system-tenant / system-area / system-auth、
IoT 分类页与 standalone store）一并回归：

```bash
cd ui && bun x --no-install vue-tsc --noEmit
cd ui && bun run test
```
