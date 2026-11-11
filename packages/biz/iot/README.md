# IoT 页面包

产品与设备（单入口「左产品、右设备」）、插件/驱动、装配与运行、接入映射与 IoT 首页的唯一实现。
告警（配置/记录/接收人 + 实时通道）与规则（规则引擎 + 数据桥接）已是独立功能包：
`@zjarlin/iot-alert-ui`、`@zjarlin/iot-rule-ui`，装一条依赖即完整可用，本包不再包含它们的实现。
工单类页面（故障/维修/保养/巡检）已从 studio 前端壳退役；巡检管理使用宿主
`ui/src/views/Inspection` 的既有页面，工单业务 API 仍在 `studio/lib/biz/iot-workorder`。

- 页面通过 [pages.ts](pages.ts) 注册，由应用壳和后端菜单 `component` 装配；
- 组件路径与后端菜单保持一致：`iot/...`（产品与设备唯一锚点是 `iot/assets/index`）；
- **一个功能一个切片**：`src/views/<切片>/` 内自带接口、表单、详情与纯函数，对外只暴露该切片的
  `public.ts`；跨切片直连内部文件会被 `node scripts/shell-thin/reach.mjs --feature-packages` 拦下；
- 包内引用统一走 `@iot/*` 别名（指向本包 `src`）；切片内部用相对路径，宿主只从 `public.ts` 取能力；
- 只被 IoT 使用的宿主件（`DetailWorkspacePanel`、`iotDriverHealth`）已随包下沉；资产树纯函数在 `views/iot/assets/asset-tree.mjs`，与本切片同处一处。

业务后端在 `studio/lib/biz/iot`，驱动 SPI 与协议实现在 `studio/lib/biz/iot/*`；前端不再维护第二套实现。

## 行内操作约定

- 行内只常驻「编辑」「删除」两个基础动作（产品行给图标按钮，设备行给文本按钮），不得折叠进「更多」下拉。
- 物模型、连接、点位、试读（实时数据）都在「编辑」工作台里作为页签，行上不再给第二份入口；产品树的右键菜单与「⋯」按钮已整体移除，同一动作只在一个地方可点。
- 主次靠样式区分：危险动作 `type="danger"`，次级动作降透明度或缩小尺寸，不做「默认透明、悬停才出现」的隐形点击区。
- 操作列宽度按按钮实宽估足，不靠省略号或换行硬塞。

## 分类维护归属

- 产品分类与设备分类是同一件事（按名字分组的一棵可拖拽的树），实现只有一份： `views/iot/assets/category/CategoryManager.vue`（树 + 行内编辑/删除 + 批量删除 + 拖拽换父级）与 `views/iot/assets/category/CategoryForm.vue`（新增/修改 + 上级分类）。
- 两者的差异收在 `views/iot/assets/category/category-source.ts` 的 `CategorySource` 描述里：接口前缀、文案、以及产品分类独有的排序值（设备分类的元数据 `sortProperty` 为空）。
- 分类维护不再有独立页面/路由：`AssetsWorkspace` 的抽屉里按 `kind` 复用同一个 `CategoryManager`（产品树筛选旁的图标按钮是唯一入口）；不得再长出第二套页面、表单或详情实现。
- 行级动作与产品树一致：编辑、删除是常驻可见的图标按钮，不折叠进「更多」。

## 分类筛选约定

- 产品分类与设备分类是同一个控件：`views/iot/assets/CategoryCascader.vue`，两栏只换数据源与筛选归属，不得各写一份级联器。
- 分类是树，必须用级联选择器逐级展开，不用「缩进标签」的普通下拉：后者分不清「远程IO / DI」和「DI」。
- 选中后回显完整路径（`showAllLevels` + `/` 分隔的面包屑），筛选条件与回显是同一条路径。
- `checkStrictly: true`：父分类本身可选（筛整支），`emitPath: false`：只取末级编号做筛选值。
- 「管理分类」是同一行的图标按钮（`aria-label` 说明是产品还是设备），不另起一行，也不在控件内重复给入口。

## 本地单组件预览（Preview.js）

本包只声明 `peerDependencies`、不装 `node_modules`，而 Preview.js 判定「工程根」用的是
**离 .vue 最近的 package.json**（就是本包），并在**读取 `preview.config.ts` 之前**用
`require.resolve('vue', { paths: [根] })` 判断是否 Vue 3。所以缺了宿主依赖时它只会说
`No compatible workspace detected`，改配置也救不回来。三件东西一起提供才能预览：

| 文件 | 作用 |
|---|---|
| `scripts/link-host-modules.mjs` | 把 `ui/node_modules` 逐条软链进本包 `node_modules`（不安装、不写 lockfile） |
| `preview.config.ts` | 补齐宿主的 alias / AutoImport / UnoCSS / dedupe / `fs.allow` |
| `preview-wrapper.vue` | 补 `main.ts` 里只做一次的事：Element Plus、i18n、全局组件、路由、`@ui-kit` 宿主端口 |

使用步骤：

```bash
# 1) 首次或 ui/node_modules 有增减后跑一次（幂等）
node studio/packages/biz/iot/scripts/link-host-modules.mjs
# 2) VS Code 里打开目标 .vue，点 __PREVIEW__ CodeLens，或右键「Preview.js: Preview」
```

注意事项：

- 软链形态的 `node_modules` 靠 `studio/.gitignore` 的 `**/node_modules`（**不带尾斜杠**）忽略；
  写成 `**/node_modules/` 匹配不到软链，`git status` 会冒出一条 `?? packages/biz/iot/node_modules`。
- **不要**把整个 `ui/node_modules` 软链过来：`ui/node_modules/@zjarlin/iot-ui` 指回本包，
  会形成软链环，Preview.js 的文件观察器报 `ELOOP: too many symbolic links`。
  脚本对每个条目先 `realpathSync` 解一层，解不开的（宿主里本身是坏自指软链）跳过并告警。
- 预览没有后端：`preview-wrapper.vue` 注入的请求实现统一返回空分页，页面显示「暂无数据」属正常。
- Preview.js 面板自身的 monaco 编辑器会报 `Failed to parse URL from /monaco-editor/min/...`，
  那是扩展 Pro 客户端（外层 shell 页）的噪声，与被预览页面无关。
- 预览不执行宿主构建插件，所以 `v-hasPermi` / `v-hasRole` 不会降级成 `v-if`（wrapper 里给了空实现），
  权限相关页面在预览里显示的是「全放行」效果。
