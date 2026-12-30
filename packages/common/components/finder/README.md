# Finder

> 依赖入口与维护约束见 [AGENTS.md](./AGENTS.md)；本文件只讲使用。

分栏浏览（macOS Finder 的分栏视图）：点一栏里的条目，右边展开下一栏；点上一栏的另一项，右边整段换成那条分支。

**为什么不用卡片矩阵**：目录一多，网格只能靠滚动和搜索找东西，"这个图元在哪一层"完全看不出来。
分栏把层级一直摆在屏幕上，路径本身就是数据——宿主可以直接把它映射到 URL、面包屑或详情面板。

组件只认 `id` / `label` / `children` / `expandable`：不认业务字段、不读权限、不加载数据，也不决定点开之后做什么。

## 用法

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { Finder, type FinderNode } from '@zjarlin/finder'

const tree = ref<FinderNode[]>([
  {
    id: 'symbols',
    label: '图元工坊',
    children: [
      { id: 'valve', label: '阀门', children: [{ id: 'ball', label: '球阀' }] },
      { id: 'pump', label: '水泵' }
    ]
  },
  { id: 'api', label: '接口' }
])
const path = ref<string[]>([])

function open(node: FinderNode) {
  // 叶子进入：由宿主决定打开编辑器 / 画布 / 详情
}
</script>

<template>
  <Finder
    v-model:path="path"
    :items="tree"
    :label="'资源浏览器'"
    empty-text="这一层还是空的"
    @open="open"
  />
</template>
```

`v-model:path` 是**选中路径**（从根到最深一层的 id 序列）。不传时组件自己维护，传了就由宿主说了算：
宿主可以把 `path` 存进 URL，刷新后恢复；`resolvePath` 会自动丢掉解析不到的尾段（元数据被删、换了数据源）。

## 空目录（用户新建的层级）

能不能多出一栏默认按 `children.length > 0` 推断——接口返回的空列表不该在右边多出一栏空列表。
但「用户点了新建目录」的那一刻它必然没有子节点，必须显式声明，否则新建出来就点不进去：

```ts
const folder: FinderNode = { id: 'new-1', label: '新建目录', children: [], expandable: true }
```

`expandable` 优先于 `children`。文档里没有子节点的节点保持叶子，不写就行。

## API

| prop          | 类型           | 默认    | 说明                                 |
| ------------- | -------------- | ------- | ------------------------------------ |
| `items`       | `FinderNode[]` | `[]`    | 根层同级节点                         |
| `path`        | `string[]`     | `[]`    | 选中路径，配 `v-model:path`          |
| `columnWidth` | `number`       | `220`   | 每栏宽度（px），容器放不下就横向滚动 |
| `label`       | `string`       | `''`    | 可访问名称                           |
| `emptyText`   | `string`       | `''`    | 空栏提示                             |
| `loading`     | `boolean`      | `false` | 加载态：栏内显示 `loadingText` 而非 `emptyText` |
| `loadingText` | `string`       | `加载中` | 加载态文案；宿主传入已翻译文案       |
| `pageSize`    | `number`       | `16`    | 每栏每页条数；`0` 关闭分页           |
| `pagerPrevLabel` | `string`    | `上一页` | 分页按钮的可访问名称（宿主给文案）   |
| `pagerNextLabel` | `string`    | `下一页` | 同上                                 |
| `disabled`    | `boolean`      | `false` | 整块只读                             |

| 事件          | 参数                   | 何时                                      |
| ------------- | ---------------------- | ----------------------------------------- |
| `update:path` | `(path)`               | 选中路径变化                              |
| `select`      | `(node, depth, path)`  | 用户改变选中项（鼠标或键盘）              |
| `open`        | `(node, depth, path)`  | 双击或 Enter                              |
| `delete`      | `(node, depth, path)`  | Cmd+Delete（macOS）或 Delete（Windows）；确认与删除由宿主处理 |
| `contextmenu` | `(node, event, depth)` | 右键（已 `preventDefault`，菜单由宿主画） |

| 插槽            | 作用域                  | 说明                                 |
| --------------- | ----------------------- | ------------------------------------ |
| `icon`          | `{ node, hasChildren }` | 行首图标，默认文件夹 / 文档          |
| `badge`         | `{ node }`              | 名称后的角标（数量、状态）           |
| `column-header` | `{ depth, parent }`     | 栏顶工具条（"新建"、"排序"之类）     |
| `trailing`      | —                       | 最后一栏之后的自定义栏（预览、详情） |

## 分页

每一栏默认按 `pageSize`（16）分页，栏底常驻一条「‹ 第几页 / 共几页 ›」。为什么是分页而不是加长滚动条：
图元一栏 579 条、模型 99 条时，一栏就是几万像素高 —— 分栏宽度只有 220px，滚动条本身就把能读的行裁掉一截，
而用户完全看不出「这一层到底有多少、我在第几屏」。分页把这两个数字直接写在栏底，和矩阵页的分页条同构。

- **每栏各自记页码**（按 `depth`）：翻第二栏不会把第一栏翻走。
- **换根重置**：`items` 换了一份清单（切根、资产重载）后页码回到第 1 页，不会停在「第 7 / 1 页」的空列表上。
- **跨页选中**：宿主从外部改 `path`（点右侧卡片、打开某张画面）时，组件先把目标项所在的页翻出来，再滚动到它。
- **键盘跨界**：`↑ ↓` 走到本页第一条/最后一条会接着翻页；`Home / End` 先把首/末页翻过去再选中。
- **筛选后越界**：页码由 `pageSlice` 收敛到 `[1, pageCount]`，不会出现一栏空白。
- `pageSize: 0` 关闭分页，退回一栏到底的纵向滚动（例如条目本来就只有几条、想让它一屏排完的宿主）。

纯逻辑在 `frontend/columns.mjs` 的 `pageSlice` / `pageOf`，与组件共用同一份测试。

## 键盘

`↑ ↓` 在本栏移动（跳过 `disabled`，到页边界自动翻页），`← →` 在栏之间移动，`Home / End` 到首尾，
`Enter / Space` 触发 `open`，`Cmd+Delete`（macOS）或 `Delete`（Windows）触发 `delete`。
组件只发删除意图并阻止浏览器默认行为，权限判断与二次确认由宿主处理。
漫游 `tabindex`：每栏只有选中项可 Tab 到，避免 20 个图元占 20 个 Tab 位。

## 与 IconRail 组合（根级 + 分栏）

第一栏是根级切换时，用 `IconRail` 做根、分栏只渲染当前根下的树：

```vue
<template>
  <div class="browser">
    <IconRail :items="roots" :active-id="rootId" @select="switchRoot" />
    <Finder :key="rootId" v-model:path="path" :items="trees[rootId] ?? []" />
  </div>
</template>
```

`switchRoot` 里把 `path` 清空并换 `rootId`。`:key` 保证换根时旧路径、滚动位置与焦点全部重置。

## 样式令牌

组件用 Element Plus 的 `--el-*` 变量，另有两个局部令牌可覆盖：

```css
.my-browser {
  --finder-column-width: 240px; /* 等价于 columnWidth prop */
  --finder-row-height: 28px;
}
```

## 验证

```bash
# 纯逻辑单测（零依赖，不含 DOM）：栏位推导、路径裁剪、方向键、分页切片与页号
node --test studio/packages/common/components/finder/tests/columns.test.mjs
```

组件渲染与键盘行为需在 182 上随宿主构建后验证：`cd ui && bun run typecheck && bun run build`。

## 形态

三个状态分别对应「正常三层展开」「`trailing` 插槽接详情区」「展开到空层」：

![三层展开](./docs/default.png)
![trailing 插槽](./docs/trailing.png)
![空层](./docs/empty.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs finder-default finder-trailing finder-empty` 生成。
