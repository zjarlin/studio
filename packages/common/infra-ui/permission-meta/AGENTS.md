# 使用与维护

> 本文件是常驻上下文，与 `studio/AGENTS.md` 共用同一份 32768 字节项目指令预算（超出从尾部静默截断）。
> 完整规则、逐文件清单与实测证据在 [`cross-repo.md`](docs/cross-repo.md)，按需打开；这里只留判据。

## 职责边界

Vue 3 `<script setup>` 工程的**编译期权限元数据采集器**：扫模板 AST 里的 `v-meta` 标记，
产出树形 `meta-tree.json`，并把 `metaId` 静态注入运行期指令 `v-permission-meta`。

只认模板。不读 script/JSDoc、不在运行期扫 DOM、不改任何业务组件的渲染逻辑。
业务组件（`BizAddBtn.vue` 等）一律黑盒：插件从不打开它的 `.vue`，也不展开它内部结构。

## 真实依赖入口

- 运行期只需要 `vue`；编译期入口需要 `vite` 与 `vue/compiler-sfc`（由 `vue` 包自带，无额外依赖）。
- 四个子入口：`.`（全量）、`./vite`（Vite 插件 + 编译器 transform）、`./meta`（纯函数 AST→元树）、
  `./runtime`（`v-permission-meta` 指令）。
- `exports` 指向 `dist/`（`bun run build` 产出），仓库内与发布包共用同一份源码 `frontend/`。
- 当前未发布 npm 制品；跨仓库接入按下方「跨仓库接入」执行。

## 最小使用

```ts
// vite.config.ts —— permissionMeta() 必须在 vue() 之前：它要改写 vue 的 compilerOptions
import vue from '@vitejs/plugin-vue'
import { permissionMeta } from '@zjarlin/permission-meta/vite'

export default defineConfig({
  plugins: [permissionMeta(), vue()],
})
```

```ts
// main.ts —— 运行期只提供当前会话的授权 id 列表
import { installPermissionMeta } from '@zjarlin/permission-meta/runtime'

installPermissionMeta(app, { granted: () => session.permissions })
```

```html
<div v-meta="{ name: '查询区域', group: 'query' }">…</div>
<BizAddBtn v-meta />
<div v-meta:id="admin_area" v-permission-meta>仅管理员可见</div>

<!-- 菜单：只打中文名，路径自动生成 -->
<div v-meta="{ parentName: '巡检管理', name: '巡检路线' }">
  <el-button v-if="$hasPermi(['inspection:route:add'])" @click="handleAdd">新增</el-button>
</div>

<!-- 也可以整个区域受控：v-if 为假时里面的按钮根本不创建，onMounted 的请求也不会发 -->
<template v-if="$hasPermi(['inspection:route:audit'])">
  <el-button @click="handleAudit">审核</el-button>
</template>
```

## 必须守住的规则

- 采集入口只有 `v-meta`：没有标记的节点不进树，黑名单标签（`el-*`/`a-*`/原生标签）显式标记才采集。
  **唯一例外是 `el-button`**：菜单扩展会自动把它的插槽文案收成 `type: 3` 的按钮，不需要任何标记。
- 元树的 `metaId` 优先级：`v-meta:id` > 业务组件兜底 `biz:<组件相对路径>` > 页面区块兜底 `page:<文件相对路径>:<文档序索引>`。
- 被别的模板当组件标签使用的 `.vue`，其内部标记整棵剔除；只在「使用它的页面」产生一个 `biz:` 节点。
- `v-meta` 编译后必须删净，产物里不得残留指令或对应的 `resolveDirective('meta')`。
- 不要为了「少写 id」引入运行期推导：`metaId` 必须是编译期常量。
- 菜单声明的「名字树」规则（`catalog/menu-extension.ts`）：
  - **名字是事实源，路径只是它的投影**。`parentName`（旧名 `group`）指向树上的任意节点，**可递归多层**；
    目录与页面都可以当父级，不是「只能两层目录」。
  - **URL 一律取文件位置**：页面段取自己的文件夹/文件名（`Repair/faultList/index.vue` → `faultList`），
    目录段取这一组页面共用的文件夹名（`mobile/` → `/mobile`、`iot/` → `/iot`）。所以页面锚点只需
    `name` + `parentName` 两项；页面/目录**都不用中文名**：名字会改，URL 不该跟着改。
  - `path` / `parent` 是**逃生口**：保住历史地址（`/Repair`、`/m`）、带参数（`/iot/plugin/detail/:id`）、
    或一个中文目录跨了两棵文件夹树时才写；两页写不同 `parent` 直接构建失败。
  - **没有旁路配置表**：菜单树上的字段（`path` / `hidden` / `button` / `permission`）
    写在页面锚点的 `v-meta` 上；**页面形状**（`layout`（旧写法 `mobileScreen`）/ `mobileFooter` /
    `keepAlive`）写在同文件的 `defineOptions({ … })` 里 —— 它们描述组件自己长什么样、会不会被缓存，
    任何拿到组件的代码都该直接读到。`v-meta` 里写这几项采集期仍读（存量不打断），但构建日志会劝迁，
    `feature-package-check` 第九条会直接报错（CI 红）；两边都写且不一致直接构建失败。字段清单只有一处：
    `frontend/catalog/meta-fields.ts` 的 `BUILTIN_META_FIELDS`（`componentOwned: true` 标出这一组，
    门禁读的是同一个标记 —— 加新字段时别再手写第二份名单）。
  - **字段集合是可扩展的注册表，不是白名单**。新增语义时先在 `BUILTIN_META_FIELDS` 加一行（拿到
    类型校验与作用域告警）；第三方页面包用 `registerMetaField()` 加自己的字段，不改采集器。
    未登记字段**不报错**（值原样透传），但会被 `feature-package-check` 拦下 —— 拼错的键在那里红。
  - **目录不归任何页面包**：目录属于应用的路由命名空间。URL 由文件夹名决定，所以改中文菜单名不会
    导致 `system_menu` 旧目录行认领不到、目录授权失效。唯一的缺口是「同一中文目录的页面分散在不同
    顶层文件夹」——那时推不出唯一 URL，门禁第九条 B 才要求有人写 `parent`；页面都在同一文件夹时
    一律放行（本仓 6 个目录全部如此）。
  - 显式值永远优先，不允许「顺手规范化」成拼音。
    升级本包对存量的验收口径是 **0 URL 漂移、0 metaId 漂移**（269 条菜单 / 9 目录实测）。
  - 页面身份：`v-meta:id` > 组件路径 > 名字拼音。**`v-meta:id` 默认不写**，只有后端已认领该 id 的
    5 处保留：`assets`、`Fault-faultList`、`Fault-faultList-detail`、`menu`、`runtime-data`——这些不要动。
  - 按钮身份：`<页面>#btn-<文案拼音>`，同名按钮追加 `@click` 片段。**权限码不是身份**——
    一个 API 权限常被多个按钮共用（列表页的「删除」与「批量删除」都是 `DELETE:/x/**`），拿它当 id 会并成一个。
  - **按钮上的 `v-meta` 是覆盖值，不是第二条声明**：同一个 `el-button` 只产出一行（名字/权限码/`sort`
    换成人写的值）。这条曾经是缺陷：两处各推一条 action，`metaId` 不同所以重复检测也拦不住，
    按钮在权限管理里出两行。`button: false` 只关自动采集，手写 `v-meta` 的按钮照采。
  - **包装组件上的权限码下放给里面唯一的按钮**：整块区域受一个权限门管时（`el-dropdown` 最典型），
    `<el-dropdown v-if="$hasPermi([…])"><el-button>更多</el-button></el-dropdown>` 采成一条（名字取文案、
    权限码取外层）。`<template v-if>` 同样算包装层。按钮自己写了就用自己的；包里有 2 个以上按钮不下放，
    只记日志点名到行。
  - **权限门只认三种写法**：`v-if="$hasPermi([...])"`（含 `v-else-if`）、`<Auth permi="...">`、
    `v-meta="{ permission: [...] }"`。`||` / `!` / 变量实参（`$hasPermi(codes)`）**有意不采集** ——
    宁可不采集也不猜错码；这类要显式写 `v-meta="{ permission: [...] }"`。
  - `lifecycle.ts` 的 `needsTemplate()` 预筛必须同时认这三种（以及存量 `v-hasPermi`）：只认 `v-meta`
    会把「只有权限门、没有 v-meta」的文件整文件跳过，孤儿权限码连告警都没有。
    包装层写 `v-meta` 也是**同一行**（不是新的一条）：按钮自己的字段赢，嵌套包装里层赢，
    包多个按钮则不合并、包装层单独一行。页面锚点自己不算包装层。
  - **页面壳**（`<MenuManagement v-meta="{ name: '视图管理' }" />` + 按钮写在 `MenuManagement.vue`）会自动跨文件采集，
    条件三合一：锚点无子节点 + 相对路径导入 `.vue` + 目标文件自己不是页面。别名/异步组件不猜，
    只记日志。壳里的按钮接在本文件按钮之后排 `sort`（共享同一条序列，别让两批各自从 1 开始）。
    壳文件**不再**被「文件没有页面锚点」点名（结论推迟到 `afterScan`，那时才知道谁被谁引用了）。
  - 推导只在 `afterScan` 做，`scanFile` 只收集声明：单阶段解析会让结果取决于文件遍历顺序
    （先读到的 group-only 页面抢先用拼音定目录，顶掉同组里显式写的 parent 或宿主 `directories`）。
  - 详情与示例见 README「按依赖装配页面与菜单」。

## 权限门：本仓只用 `v-if` / `<Auth>`（`./directive` 只兜底外来包）

**本仓 142 处存量 `v-hasPermi` 已全部迁成 `v-if="$hasPermi([...])"`**（35 个文件，2026-11-16），
`rg 'v-hasPermi|v-hasRole' ui/src studio/packages` 应为 0 命中。新代码不得再写指令。

`./directive` 的降级能力保留，只为第三方页面包与未迁移的存量宿主兜底（宿主里 `warn: command === 'serve'`
就是给这类漏网指令报警的）。它解决的仍是同一个物理问题：
「元素隐藏了、子组件照样挂载、`onMounted` 照样发请求」。

- 运行期指令**物理上无法**阻止创建：`mountElement` 先 `mountChildren()` 后 `beforeMount`，
  `mountComponent` 先 `setupComponent()` 后跑 vnode 指令钩子。不要试图在运行期「修好它」。
- 唯一解是编译期降级：`demotePermissionDirectives()` 把指令改写成 `v-if`，
  条件表达式是 `$hasPermi([...])` / `$hasRole([...])`，由宿主挂在 `app.config.globalProperties`。
- 实现必须在**根节点**一次遍历整棵树：本包 transform 排在结构化指令 transform 之后，
  只有 ROOT 时 `v-if` / `v-else` 还是模板原样，子节点的分支早已被 `transformIf` 拆走。
- 合并规则：无 `v-if` → 新增；有 `v-if` / `v-else-if` → 相与；有 `v-else` → 升级为 `v-else-if`；
  同元素多指令按 `&&` 合并。改 `exp.content` 会生成 `_ctx.(...)` 坏代码，必须新建表达式节点。
- 裸 `<template v-hasPermi>` 补了 `v-if` 后要同步 `tagType = 3`，否则产物是真实 `<template>` 元素、内容不渲染。
- 与 `v-for` 同元素只能引用常量：`v-if` 优先级更高，条件在循环作用域之外求值；需要按行判断时把门提到外层 `<template>`。
- 新代码不再写指令：用 `<Auth permi>` / `<Auth role>`（`@zjarlin/ui-kit/components/high-level/auth`）或 `v-if="$hasPermi([...])"`。
  采集器对这三种写法都会落权限码（见上），迁移不会让权限管理里的码变空。
  宿主对残留指令只在 dev 打一次弃用提示，运行期直接隐藏保留为兜底。

改动这段逻辑必须同时跑 `bun run test`（含 `test/directive.test.ts`）与宿主真机模板编译，
不要只看单元测试：结构化指令的 transform 顺序是最容易回归的地方。

## 验证

在本包目录执行（`bun run install` 之后）：

```bash
bun run typecheck     # tsc --noEmit
bun run test          # 采集规则、黑盒不外泄、运行期判定、路径推导
bun run build         # 产出 dist/ 与 d.ts
bun run pack          # build + bun pm pack，打成宿主可直接 file: 依赖的 tgz
bun run demo:install  # 示例是独立小工程，自带 lockfile
bun run demo:build    # 产物在 examples/dist 与 examples/meta-tree.json
```

示例的 `meta-tree.json` 是编译期采集结果，用来人工核对两种标记场景、黑盒组件与兜底 id。
跨仓库接入方式与资源扩展 / 同步端口见 [`docs/cross-repo.md`](docs/cross-repo.md)。
