# @zjarlin/permission-meta

> 位置：`studio/packages/common/infra-ui/permission-meta`（本仓库是唯一源码来源）。跨仓库接入用本包 `bun pm pack`
> 出的 tgz（宿主以 `file:vendor/<tgz>` 依赖），不复制源码、不走外网 git；详见
> [AGENTS.md](AGENTS.md#跨仓库接入当前唯一方式)。

编译期把 Vue 3 `<script setup>` 项目里所有 `.vue` 的 template AST 扫一遍，产出**树形权限元数据**
`meta-tree.json`，供后台配置「组件 / 区块可见性」；配套一个运行期指令 `v-permission-meta` 按元数据 id
控制节点显隐。**不再手写权限编码**，元数据由模板自己长出来。

- 零运行时开销：`v-meta` 是采集标记，编译后从产物里删干净；`metaId` 以编译期常量写进指令参数，运行期不读任何 DOM 属性。
- 业务组件是黑盒：插件从不打开业务组件自己的 `.vue`，也不展开它内部结构；它作为单个树节点参与。
- 只采 template：不读 script / 不读 JSDoc，不跑运行期 DOM，全部能力收敛在 AST 阶段。

## 三层

| 入口 | 职责 | 依赖 |
| --- | --- | --- |
| `@zjarlin/permission-meta/vite` | 编译器 transform：采 `v-meta` → 元树；把 `metaId` 静态注入 `v-permission-meta` | vite, vue/compiler-sfc |
| `@zjarlin/permission-meta/meta` | 纯函数：模板 AST → 元树。无 vite、无 Vue 运行时，可整体搬走 | 无 |
| `@zjarlin/permission-meta/runtime` | `v-permission-meta` 指令：拿编译期写死的 `metaId` 查授权集合 | vue |

## 权限门：本仓只用 `v-if` / `<Auth>`，指令只给外来包兜底

> **本仓现状（2026-11-16）**：142 处存量 `v-hasPermi` 已全部改写成 `v-if="$hasPermi([...])"`（35 个文件），
> `rg 'v-hasPermi|v-hasRole' ui/src studio/packages` 应为 0 命中（只剩注释）。新代码不得再写指令。

### 采集器同时认三种权限门

迁移不会让「权限管理」里的按钮权限码变空 —— `menu-extension` 的 `permissionOf()` 按下列顺序取值：

| 写法 | 是否采集 |
| --- | --- |
| `v-meta="{ permission: ['a:b:c'] }"` | ✅ 优先级最高（显式值永远赢） |
| `<Auth permi="a:b:c">` / `:permi="['a:b:c']"` | ✅ 普通属性读字面量，绑定属性读数组字面量 |
| `v-if="$hasPermi(['a:b:c'])"` / `v-else-if` | ✅ 纯调用取码；`ok && $hasPermi(...)` 只取权限那半边 |
| `v-if="$hasRole(['admin'])"` | ✅ 角色门同样落码 |
| `v-if="$hasPermi(codes)"`（变量实参） | ❌ 有意放弃：不猜运行期才确定的值 |
| `v-if="a \|\| $hasPermi(...)"` / 含 `!` | ❌ 有意放弃：布尔结构已经不是「需要什么权限」 |

放弃的那两种写法**不会静默**：要么在元素自己身上补 `v-meta="{ permission: [...] }"`，
要么离开「没有页面锚点」的名单（`afterScan` 会逐个点名）。

### 为什么必须编译期解决，不能靠运行期指令


**运行期指令不可能阻止组件创建**：`mountElement` 先 `mountChildren()` 再跑 `beforeMount`，
`mountComponent` 先 `setupComponent()` 再跑 vnode 指令钩子。所以指令最多只能 `display: none`，
被隐藏的组件照样 `setup()`、照样在 `onMounted` 里发接口请求 —— 这正是「按钮看不见但接口还在调」的成因。

`demotePermissionDirectives()` 在**编译期**把这两个指令改写成 `v-if`，条件为假时组件根本不会被创建：

```ts
// vite.config.ts
import vue from '@vitejs/plugin-vue'
import { demotePermissionDirectives } from '@zjarlin/permission-meta/directive'

export default defineConfig({
  plugins: [
    vue({
      template: {
        compilerOptions: { nodeTransforms: [demotePermissionDirectives()] },
      },
    }),
  ],
})
```

```ts
// main.ts —— 改写后的模板读这两个全局方法（判定函数由宿主提供）
app.config.globalProperties.$hasPermi = checkPermi
app.config.globalProperties.$hasRole = checkRole
```

改写规则：

| 原写法 | 产物 |
| --- | --- |
| 只有 `v-hasPermi` | 新增 `v-if="$hasPermi([...])"` |
| 已有 `v-if` / `v-else-if` | 条件相与，保持原分支关系 |
| 已有 `v-else` | 升级为 `v-else-if="$hasPermi([...])"` |
| 同元素多个权限指令 | 按 `&&` 合并 |

- 表达式缺省（`v-hasPermi` 不带值）按 `[]` 处理并告警。
- 与 `v-for` 写在同一元素时，`v-if` 优先级更高、条件在循环作用域外求值，只能引用常量字面量；
  需要按行判断时把权限门提到外层 `<template>`。
- 选项：`directives`（指令名 → 全局方法名，默认 `{ hasPermi: '$hasPermi', hasRole: '$hasRole' }`）、
  `warn`（逐条打印调用点，默认关闭；dev server 建议 `warn: command === 'serve'`）、`onWarn`。

本仓新代码直接用组件门 `<Auth permi="...">`（见 `@zjarlin/ui-kit/components/high-level/auth`）或 `v-if="$hasPermi([...])"`，
语义与降级后的产物完全一致，模板里不必依赖这条编译器规则。下表是给**第三方页面包 / 存量宿主**保留的兜底能力：

## 标记方案

### 两种写法

```html
<!-- 普通传参：名称 / 描述 / 分组，全部是字面量（不做运行期求值） -->
<div v-meta="{ name: '查询区域', desc: '关键字与筛选', group: 'query' }">…</div>

<!-- 指定稳定固定 id：优先级最高，防止模板增删节点导致 id 漂移 -->
<div v-meta:id="user_query_area">…</div>

<!-- 两者可同时写：id 供权限控制，对象供后台展示 -->
<el-table v-meta:id="result_table" v-meta="{ name: '结果表格', group: 'result' }" />
```

`v-meta:id` 收 `v-meta:id="user_query_area"`（裸标识符）与 `v-meta:id="'page:a:b'"`（含 `:` 时必须加引号）；
其余形态（成员表达式、拼接、模板插值）一律告警，避免「以为是固定 id，其实在跑表达式」。

### 两种场景

```html
<!-- 场景 A：页面内就地区块，不抽组件 -->
<div v-meta="{ name: '查询区域', group: 'query' }">
  <el-input v-model="kw" />
</div>

<!-- 场景 B：独立业务组件，黑盒，只记它自身一个节点 -->
<BizAddBtn v-meta />
```

### 兜底 id（不手写 id 时）

| 来源 | 格式 | 例子 |
| --- | --- | --- |
| 页面就地区块 | `page:文件相对路径:节点索引` | `page:src/views/Order.vue:4` |
| 独立业务 SFC 组件 | `biz:组件相对路径` | `biz:src/components/BizAddBtn.vue` |

- **索引是「文档序」**：按出现顺序数，`v-for` / `v-if` 不额外展开，循环实例复用同一个 `metaId`，权限统一控制。
- **同一业务组件全站共用一个 `biz:` id**：`<BizAddBtn v-meta />` 写在哪一页都一样，后台配一次到处生效。
- 组件解析不到本地来源（全局注册、动态组件、`el-*` 这类基础组件被显式标记）时退回页面就地区块的 `page:` id 并告警。
- 想让 id 不受模板增删影响，就给会漂移的区块手动写 `v-meta:id`——这正是它存在的意义。

### 过滤规则

- **只有写了 `v-meta` 的节点才进元树**，没有 `v-meta` 的节点全部跳过，没有第二种自动采集入口（所以黑名单天然不会「扫进来」）。
- 黑名单前缀 `el-*`、`a-*`（ElementPlus / Antdv）与原生标签（`div`/`span`/`button`/`input`/`p`/`label` …）**默认不采集**。
- **但显式写了 `v-meta` 就允许采集**——这正是「页面就地划分区块」的用法，例如
  `<div v-meta="{ name: '查询区域' }">`。
- **未标记的组件整棵子树都跳过**：`<el-form><el-row><span v-meta/></el-row></el-form>` 里那个 `span`
  不会被孤立成根，因为组件是黑盒，插件不进去翻。
- 以上是 **meta-tree（`v-permission-meta` 的显隐元数据）** 的规则。**菜单目录（`menu-catalog.json`）
  多一条自动采集输入**：`el-button` 的插槽文案会直接变成 `type: 3` 按钮，不需要任何标记
  （见「按钮：只要是个组件就进权限管理」）。两者共用同一份 AST，但产出分开。

### 业务组件：黑盒，内部标记不外泄

插件会扫**所有** `.vue`，包括 `BizAddBtn.vue` 这种业务组件自己的文件。为防止「组件内部实现」
冒充页面级可配置区块，规则是：

- 只要某个文件**被别的模板当作组件标签使用**（`<BizAddBtn />`，无论有没有写 `v-meta`），
  它就按 **黑盒组件**处理——它自己文件里的 `v-meta` 只作采集标记，**不进 `meta-tree.json`**；
- 真正进元树的，是「**使用**这个组件的那一页」里那个 `biz:` 节点（`tag` 记组件标签、`sourceFile` 记页面）；
- 判据是「被 `.vue` 模板里的组件标签用到」，不是「被谁 import」——所以路由懒加载的页面
  （`() => import('./pages/X.vue')` 写在 `.ts` 里）不算组件，它的区块仍是页面级根；
- `layout` / `App.vue` 这类没有被谁当组件用的文件，照常出根。

结果：**后台看到的每一个可配置区块，都真的属于某个页面**，不会翻出业务组件的内部结构。
若某组件确实希望把自己的内部区块暴露成可配置项，请在**使用它的页面**上标记，而不是在组件内部标记。

### 层级怎么定

一棵树里的下一层，是**最近的标记后代**；中间夹着的原生元素与 `<template>` 是透明的、会被穿透：

```html
<div v-meta="{ name: '顶层' }">
  <section>                                  <!-- 没标记，透明 -->
    <div v-meta="{ name: '子块' }">…</div>    <!-- → 顶层的 children -->
    <span v-meta="{ name: '另一个子块' }" />  <!-- → 顶层的 children -->
  </section>
  <BizAddBtn v-meta />                       <!-- 组件节点，不展开 -->
</div>
```

## 产出

`meta-tree.json`（默认写在项目根，可用 `output` 改）**顶层是根数组**，每个节点结构固定：

```json
[
  {
    "metaId": "page:src/App.vue:0",
    "name": "查询区域",
    "desc": "关键字与筛选条件",
    "group": "query",
    "sourceFile": "src/App.vue",
    "tag": "div",
    "children": [
      {
        "metaId": "biz:src/components/BizAddBtn.vue",
        "name": "",
        "desc": "",
        "group": "",
        "sourceFile": "src/App.vue",
        "tag": "BizAddBtn",
        "children": []
      }
    ]
  }
]
```

- `build` 与 `dev` 启动都会产出；HMR 改动 `.vue` 会即时刷新（不必等浏览器再请求一次）。
- 同一份源码两次构建结果字节一致（按 `sourceFile` 排序），可直接进版本库对账或喂给后台。
- 顶层数组只含**页面级**根：被当作组件使用的文件（黑盒组件内部）整棵剔除，构建日志会打印
  `黑盒组件内部标记不计入元树：…`，便于核对。

## 接入

```ts
// vite.config.ts
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { permissionMeta } from '@zjarlin/permission-meta/vite'

export default defineConfig({
  plugins: [
    // 必须排在 vue() 之前：它要在 configResolved 时改写 vue 的 template.compilerOptions。
    permissionMeta({ output: 'meta-tree.json' }),
    vue(),
  ],
})
```

```ts
// main.ts —— 运行期只提供「当前用户授权 id 列表」
import { createApp } from 'vue'
import { installPermissionMeta } from '@zjarlin/permission-meta/runtime'
import App from './App.vue'

createApp(App)
  .use({
    install(app) {
      installPermissionMeta(app, { granted: () => session.permissions })
    },
  })
  .mount('#app')
```

```html
<!-- 页面里：metaId 由编译期写死进指令参数，运行期只做一次集合查找 -->
<div v-meta:id="admin_area" v-permission-meta>仅管理员可见</div>

<!-- 也可以就地传授权列表，覆盖全局 -->
<div v-meta:id="auditor_area" v-permission-meta="['auditor_area']">审计可见</div>
```

### 选项

`permissionMeta(options)`：

| 选项 | 默认 | 说明 |
| --- | --- | --- |
| `output` | `meta-tree.json` | 元数据输出路径，相对项目根 |
| `root` | Vite root | 路径基准 |
| `directories` | `['src', 'packages']` | 采集要扫的顶层目录 |
| `exclude` | — | 额外排除的路径正则（`node_modules` 已默认排除） |
| `log` | `true` | 是否打印每个文件的采集汇总 |

`installPermissionMeta(app, options)`：

| 选项 | 默认 | 说明 |
| --- | --- | --- |
| `granted` | `[]` | 授权 id 列表，或返回列表的函数（可动态） |
| `superPermission` | `*:*:*` | 命中即全部放行 |
| `wildcard` | `true` | 是否接受通配 `*` |
| `onDenied` | `remove` | 未授权时 `remove`（换注释节点，等价 `v-if=false`）或 `hide`（`display:none`） |

## 按依赖装配 Vite 插件

`@zjarlin/permission-meta/vite-plugins` 的 `vitePlugins(root)` 接收前端项目目录，可直接放入 Vite 的
`plugins` 数组。它只读取该目录的 `package.json` 中的直接 `dependencies`，在 Vite 初始化前调用
这些包的 `./vite-plugin` 默认工厂。没有这个导出就跳过，入口或工厂无效时直接报错。

导出指向包内可由 Node 加载的 ESM 文件，工厂无参数，返回一个 Vite 插件。用于必须在浏览器执行
应用模块前生效的能力，例如[首屏骨架](../startup-skeleton/README.md)。改动宿主依赖后重启 Vite 或重新构建。

## 边界

- **不改业务组件渲染逻辑**：只对「写了 `v-meta` / `v-permission-meta` 的标签」动手，其它标签一个字符都不碰。
- **不把 ElementPlus 底层组件扫进元树**：`el-*` / `a-*` 默认不采集、不下钻；只有被显式 `v-meta` 时才作为单个节点。
- **不在运行期扫 DOM**：元数据全部在 AST 阶段定稿，运行期只读编译期常量。
- **不读 script**：不解析 JSDoc、装饰器、注释里的任何元信息；组件来源只按静态 `import X from './X.vue'`（含 `./x`、`@/x`、`/src/x` 与项目自定义别名）判定。
- **组件内部不展开**：业务组件只作为一个 `biz:` 节点；组件自己 `.vue` 里的标记不会平铺进元树。
- **`v-meta` 零残留**：编译后被移除，产物里搜不到 `v-meta`，也不会有对应的 `resolveDirective("meta")`。
- **已知限制：<template> 上不能挂 `v-permission-meta`**。Vue 会把 `<template>` 上除 `v-if`/`v-for`/`v-slot`
  之外的指令静默丢弃，插件对这种情况会告警；请把指令移到真正渲染的元素/组件上。
  （纯 `<template v-meta>` 只作元数据分组用，不渲染 DOM，可以正常采集。）

## 本地验证示例

`examples/` 是一个最小可运行工程，把两种场景、`v-meta:id`、`v-if`/`v-for`、黑名单标签显式标记、
以及运行期指令一次演完：

```bash
bun run --cwd examples dev                          # 或
node node_modules/vite/bin/vite.js --config packages/common/infra-ui/permission-meta/examples/vite.config.ts
```

构建一次看产物（会在示例目录生成 `meta-tree.json`）：

```bash
bun run demo
```

## 目录

```
packages/common/infra-ui/permission-meta/
  frontend/meta.ts      # 纯逻辑：AST → 元树，字面量解析，黑名单判据
  frontend/vite.ts      # 编译器 transform + 宿主插件（采集、注入、写文件、HMR）
  frontend/directive.ts # v-hasPermi / v-hasRole 编译期降级为 v-if（只给外来包兜底）
  frontend/runtime.ts   # v-permission-meta 指令
  frontend/index.ts     # 统一出口
  examples/        # 最小可运行示例
```

## 按依赖装配页面与菜单

`./page-catalog-plugin` 的 `pageCatalog()` 将菜单采集和页面发现一起接入 Vite，放在 `vue()` 前。ESM 配置可直接 import；CommonJS 配置用 `await import('@zjarlin/permission-meta/page-catalog-plugin')`。

宿主运行时 `dependencies` 里**装了**的包只要带页面目录（`frontend/views`，历史布局 `src/views`）就贡献页面 —— **不需要 `pages.ts`，也不需要 `exports['./pages']`**：`pageCatalog()` 在 Node 侧按目录展开成静态 import 表，「装一个依赖就出现菜单」不再依赖每个包手抄一行同样的 glob。仍可写 `pages.ts` 收窄「哪些文件算页面」（例如同目录下的表单组件不算页面）。`virtual:page-catalog` 导出合并后的 `pages` 和 `catalog`，构建同时输出 `menu-catalog.json`。不会扫描仓库里其他包或传递依赖。

布局插件使用同一条直接依赖边界：功能包导出 `./layout-plugin`，宿主在 `ui/src/host/registrations.ts` 里显式 import 它们，绑定到 `HOST_LAYOUT_PLUGINS`；宿主的 `layout/contributions` 插件在当前 Cordis 根下逐项装载，注册表经 `layout/vue-host` 注入 Vue。宿主不手工 import 业务组件，也不向 `AdminLayout` 传业务参数或另起 Context。

Cordis 业务插件使用同一条直接依赖边界：功能包导出 `./cordis-plugin`，宿主在同一个注册模块里显式 import 它们，绑定到 `HOST_CORDIS_PLUGINS`。该模块顶部同时按包 import `./di`，让注解 provider 在 DI 桥接初始化前进入元数据；桥接层统一用 `getAll` 遍历并转成 `ctx.provide`，不为每个服务恢复空插件。插件需要配置、路由、国际化、请求或身份时，通过 `inject` 声明 `host:*` 服务，不能回到宿主路径或集中式 `builtinPlugins` 清单。

### 只写中文名（推荐）

```vue
<template>
  <!-- 就写这些：别的都不想写 -->
  <div v-meta="{ parentName: '巡检管理', name: '巡检路线' }">
    <!-- 按钮连 v-meta 都不用写：文案就是名字，v-if 里的 $hasPermi 就是权限码 -->
    <el-button v-if="$hasPermi(['inspection:route:add'])" @click="handleAdd">新增</el-button>
    <el-button v-if="$hasPermi(['inspection:route:remove'])" @click="handleDelete(row.id)">删除</el-button>
  </div>
</template>
```

上面这一块产出 1 个目录 + 1 个页面 + 2 个按钮：

| 产出 | 名字来源 | 路径 | 身份 |
| --- | --- | --- | --- |
| 虚拟目录 | `parentName: '巡检管理'` | 页面所在的**文件夹名**（`Inspection/` → `/inspection`）；页面直接躺在根下才退回中文名拼音 | `directory:<路径>` |
| 页面 | `name: '巡检路线'` | 文件位置（`Inspection/line/index.vue` → `/inspection/line`）；中文文件名转拼音 | `<包名>:<组件路径>` |
| 按钮 | 插槽文案「新增」/「删除」 | 无（不参与路由） | `<页面>#btn-<文案拼音>` |

### 字段注册表

字段集合**不是白名单**，而是一张可扩展的注册表（`frontend/catalog/meta-fields.ts`）。
它只干两件事：给字段一个类型（`boolean` 写了 `'yes'` 构建期直接报，不静默按 false 处理）、
给字段一个归属（`icon` / `order` 以后端菜单配置为准）。未登记的字段值原样透传，不报错 ——
第三方页面包用 `registerMetaField()` 给它类型与语义即可，不必改采集器。

| 字段 | 类型 | 作用域 | 含义 / 缺省行为 |
| --- | --- | --- | --- |
| `name` | string | 页面 / 目录 / 按钮 | 菜单名。页面与目录必填；按钮省略时取插槽文案 |
| `parentName` | string | 页面 / 目录 | 父级的中文名，**可递归多层**（旧名 `group` 等价）。不写 = 一级菜单 |
| `parent` | string | 页面 / 目录 | 逃生口：只有当**目录结构表达不出**想要的 URL 时才写（见「目录 URL」）。正常页面不需要它 |
| `path` | string | 页面 / 目录 | 逃生口：自己的绝对 URL。不写 = 目录取文件夹名、页面取文件位置（推荐，也是唯一需要写的两个字段之外的选项） |
| `layout` ⚙️ | `'admin'` \| `'mobile'` \| `'fullscreen'` | 页面 | 这一页渲染在哪个壳里。缺省 `admin`（后台外框）；`mobile` = 移动业务壳（现场页）；`fullscreen` = 不挂任何壳（大屏驾驶舱）。**正式位置是 `defineOptions({ layout })`**，见「页面形状」 |
| `mobileScreen` ⚙️ | boolean | 页面 | `layout: 'mobile'` 的旧写法，等价；新页面写 `layout` |
| `mobileFooter` ⚙️ | boolean | 页面 | 移动页是否显示底栏（默认 Tabbar 或注册型底栏）。只对 `layout: 'mobile'` 的页面有意义；未声明或 `false` 都隐藏。**正式位置是 `defineOptions({ mobileFooter })`** |
| `hidden` | boolean | 页面 / 目录 | `true` = 不进侧栏菜单（路由仍然挂载、仍可授权）。**这是进不进侧栏的唯一开关** |
| `permission` | string | 全部 | 进入该节点的权限码；按钮还可用 `v-if="$hasPermi([...])"` / `<Auth permi>` 提供 |
| `keepAlive` ⚙️ | boolean | 页面 | `false` = 不参与 KeepAlive 缓存。**正式位置是 `defineOptions({ keepAlive })`**；与另外三个形状字段不同，这一项**同时也落库**（`system_menu.keep_alive`，后台「系统管理 → 菜单」的「缓存状态」）。两边取向是 `false` 优先：后台能加「不缓存」，但推不翻源码声明的 `false` |
| `alwaysShow` ❌ | — | — | **已删除**（2026-12-02）：侧栏装配 `buildNavigation` 从来不读它，`system_menu.always_show` 列已由迁移 `20261217.100000` 删掉。写进 `v-meta` 会被 `feature-package-check` 第九条拦下 |
| `button` | boolean | 页面 | `false` = 不自动采集本页按钮（手写 `v-meta` 的按钮照采） |
| `directory` | boolean | 任意 | `true` = 这个节点是虚拟目录，不是页面 |
| `page` | string | 页面 | **不必写**：模板最外层标记本来就是页面；只在锚点被迫不在最外层时用来指认 |
| `desc` | string | 任意 | 这一块在元树里的说明文字，不进菜单 |
| `componentName` | string | 页面 | **不用写**：取同文件 `defineOptions({ name })`；写了会告警，与它不一致时构建失败 |
| `icon` / `order` | string / number | 页面 / 目录 | **不要写**：以后端菜单配置为准（管理员界面的图标选择器与拖拽排序）。写了会告警，值仍作为「库里还没有这条菜单」时的首扫默认值采集 |

⚙️ = **页面形状字段**：描述「这个组件渲染成什么样、会不会被缓存」，正式位置是**同文件的
`defineOptions({ … })`**，`v-meta` 只是兼容别名。

理由：这类字段任何拿到组件的地方都该读得到（`<component :is>`、单测、Storybook、路由守卫），
不必先跑一遍菜单采集；而 `v-meta` 描述的是「它在菜单树里的位置与身份」（父级、URL、权限、显隐）。
现状是两边都收：只写 `v-meta` 仍被采集（存量页面不被打断），但构建日志会点名劝迁，
`feature-package-check` 也会把它当成违规项报出来（CI 红，见本文末）；**两边都写且不一致直接构建失败**
（与 `componentName` 同一口径，不让「运行期听谁的」靠运气）。

```vue
<script setup lang="ts">
defineOptions({ name: 'MobileHome', layout: 'mobile', mobileFooter: true, keepAlive: false })
</script>

<template>
  <!-- 页面位置 frontend/views/mobile/home/index.vue → /mobile/home；不需要 path / parent / hidden -->
  <main v-meta="{ parentName: '移动端', name: '移动端首页' }" />
</template>
```

`keepAlive` 是这一组里唯一的例外：其他三个（`layout` / `mobileScreen` / `mobileFooter`）纯由源码决定，
落库只会多一份可能不一致的副本；而「这页要不要缓存」是运行期代价（内存、轮询、画布句柄、草稿存活），
管理员需要按现场的机器情况单独调。所以它两边都有来源：源码是**首扫默认值**（落库那一列），
后台「缓存状态」可以在库上改。

判定规则是 **`false` 优先**，不是「后台覆盖源码」：`@zjarlin/layout` 的 `isCacheablePage()`
拿组件 meta 与菜单装配算出的 `getNoCachePaths()` 取「任一为 false 即不缓存」。理由是代价不对称 ——
漏缓存只是重新取一次数，错缓存会留下一个一直在跑的实例。所以后台能把「缓存」改成「不缓存」，
但推不翻源码声明的 `keepAlive: false`（要放开得先改源码）。

只认可静态字面量：`layout: shellVariable` 这类表达式读不出来，按「没声明」处理（不猜值）。
注释里的 `defineOptions({ … })` 不算声明 —— 文档示例写进注释是很自然的写法，被当成真实声明会让人
删掉真声明后页面还挂在原来的壳里。

要加自己的字段：

```ts
import { registerMetaField } from '@zjarlin/permission-meta/catalog'

// 在页面包的 frontend/index.ts（或 ./di 入口）顶层调用一次即可：采集发生在构建期，晚于模块求值。
registerMetaField('scene', { type: 'string', summary: '现场作业的场景编码', scope: ['page'] })
```

门禁（`feature-package-check` 第九条）从这张表里抽字段名，逐键校验页面锚点 ——
所以拼错的键（`mobilScreen`）会在合并前被拦住，而不是安静地「没生效」。

同一条还会读表上的 `componentOwned` 标记：带这个标记的字段（`layout` / `mobileScreen` /
`mobileFooter` / `keepAlive`）一旦出现在页面锚点里就报错，文案指路 `defineOptions({ … })`。
这是有意为之的「硬切断」——采集期为了不打断存量页面仍然读 `v-meta`，如果门禁也放行，
那句「兼容」就会变成永久事实源，`defineOptions` 里那份永远不会有人写。

### 选壳：`layout`

这一页外面套什么，写在**同文件的 `defineOptions`** 里（`v-meta` 里写仍兼容，但门禁会报）：

```vue
<!-- 现场作业页（手机竖屏）：整页渲染在 MobileLayout 里，顶栏与底部操作区由插槽插件提供 -->
<script setup lang="ts">
defineOptions({ layout: 'mobile', mobileFooter: true })
</script>
<template>
  <FieldTask v-meta="{ parentName: '现场作业', name: '现场任务' }" />
</template>

<!-- 大屏驾驶舱：不挂任何壳，独占视口 -->
<script setup lang="ts">
defineOptions({ layout: 'fullscreen' })
</script>
<template>
  <CockpitView v-meta="{ parentName: '驾驶舱', name: '产线总览' }" />
</template>
```

`layout` 只有三个值，**构建期校验**（写成 `fulscreen` 直接报错，不会安静地退回后台壳）：

| 值 | 外面套什么 | 用于 |
| --- | --- | --- |
| `admin`（缺省） | 后台外框：侧栏 + 顶栏 + 页签 | 绝大多数菜单页 |
| `mobile` | 移动业务壳 `MobileLayout`：正文 + 可选顶栏 / 导航区 / 底栏 | 现场作业页 |
| `fullscreen` | **什么都不套**，整页自己占满视口 | 大屏驾驶舱、投屏看板 |

三个轴是**正交**的，不要混着理解：

- `layout` 决定「外面套什么壳」（本字段，路由级）；
- `CockpitPanel` 之类的组件决定「这一屏放哪个画面」（页面内部）；
- `mode=run` 决定「运行期 URL 状态」（页面参数）。

所以「全屏驾驶舱」＝ `layout: 'fullscreen'` + 页面内部用 `CockpitPanel`；
**不需要**再有一个 `CockpitLayout` —— 大屏是「菜单里的一页」，不是另一个应用，
路由、权限、页签身份全部照旧。

注意 `layout` **不是**「菜单显隐」。它只决定这一页用哪个壳，不影响菜单树：
菜单显隐在任何一端都只有一个判据 —— `hidden`（落库 `visible`）。
移动壳默认不挂菜单，需要导航条时读 `MENU_ITEMS`（与后台侧栏同一份），所以不存在
「PC 显示、手机隐藏」的第二套开关。详见 `@zjarlin/layout` 的 README「移动端没有第二套菜单」。
移动页底栏默认关闭。需要显示默认 Tabbar 或注册型底栏时，在同一页面锚点声明 `mobileFooter: true`；未声明与 `false` 都隐藏，只影响该页。

`mobileScreen: true` 是 `layout: 'mobile'` 的**旧写法**，采集时归一到 `layout`，两者等价。
新页面一律写 `layout`。

链路是三段，缺一段就不生效：

| 段 | 位置 | 做什么 |
| --- | --- | --- |
| 声明 | 页面 `.vue` 的 `defineOptions`（`v-meta` 为兼容别名） | 采集进 `MenuDeclaration.layout` / `mobileFooter`（构建产物 `virtual:page-catalog`） |
| 路由 | 宿主的 `describePage()` → `@zjarlin/navigation/menu-routes` 的 `planMenuRoutes` | 从构建产物读（**不是**从数据库行），写进路由规格的 `meta.layout` / `meta.mobileFooter` |
| 选壳 | 宿主 `ui/src/App.vue` 的 `shellOf`（`@zjarlin/layout/shell` 的 `useAppShell`） | `meta.layout` 决定挂 `AdminLayout` / `MobileLayout` / 不挂壳；`mobileFooter` 只由 `MobileLayout` 读 |

为什么不落数据库：它描述「这一页长什么样」，不是「菜单怎么显示」。管理员可以改标题、图标、
排序，但不该能改一页用哪个壳 —— 那会让同一份源码在两边渲染成两个东西。
`defineOptions({ layout })` 是菜单页的**唯一**声明方式（采集后写进 `route.meta`）；不进菜单的独立页面
（手写路由）则直接由运行期从组件选项读 —— 两条路径读的是同一个键，见 `useAppShell` 的选壳优先级。

### 目录 URL：取文件夹名

目录的 URL 和页面同一条规则 —— **看文件位置**。同一目录下的页面都放在同一个文件夹里，那个文件夹名
就是目录段：

```
frontend/views/mobile/home/index.vue  + parentName: '移动端'  → /mobile/home（目录 /mobile）
frontend/views/mobile/edit/index.vue  + parentName: '移动端'  → /mobile/edit
frontend/views/iot/assets/index.vue   + parentName: '物联网'  → /iot/assets（目录 /iot）
frontend/views/system/user/index.vue  + parentName: '系统管理' → /system/user（目录 /system）
```

所以页面只要写 `{ name, parentName }` 两项：`path` 与目录 URL 都是从文件位置推出来的，改中文菜单名
不会改 URL。深度按「最浅那一页的文件夹链减一层」算，减完没有前缀（页面直接躺在 `views/` 根下）时
才退回中文名拼音。

`parent` 仍然保留，但只在**目录结构表达不出**想要的 URL 时用（想保住历史地址、或一个中文目录要跨
两棵文件夹树）。它写在一页上，整组页面都跟着走；两页写不同 `parent` → 构建期报错，点名两个文件。
**新页面不需要写它。**

为什么以前要人钉、现在不用：目录属于**应用的路由命名空间**，URL 一变 `system_menu` 里旧目录行就
认领不到（停用，`role_menu_mapping` 上的目录授权一并失效）。以前的兜底是中文名拼音，于是改一次中文名
就等于换目录，才需要有人写 `parent` 钉住。改成「URL = 文件夹名」之后这条风险由目录结构本身承担，
页面少写两行、也不会因为某一页被删而漂移。

### 路径推导（文件夹是事实源，中文名只是展示）

**页面**用文件位置，不用中文名：

```
Repair/faultList/index.vue   + parentName: '维修管理'  →  path: faultList
iot/driver/runtime/index.vue + parentName: '物联网'    →  path: driver/runtime
维保/保养/index.vue           + parentName: '维修管理'  →  path: bao-yang
```

需要钉死地址（`/iot/device`、`/iot/driver/runtime` 这类与文件位置不同的，或带路径参数的
详情页）时，就写在这一页自己的 `v-meta` 里：

```vue
<div v-meta="{ parentName: '物联网', path: '/iot/device', name: '设备中心' }">
```

- 为什么不用中文名：**名字会改（「故障上报记录」→「故障记录」），URL 不该跟着改**；文件位置天然唯一，
  不会「两个模块都叫巡检路线」直接构建失败。
- 规则是**按段数**剥掉父目录（不比对字符串，因为父目录名可能是拼音），至少留一段。
- ASCII 原样保留（`faultList` 不会变成 `fault-list`），只有中文才转拼音。
- 存量 40 个页面全是这条规则推出来的，所以**升级本包不会改任何一个 URL**（实测 0 漂移）。

保住 `/Repair` 这类存量 URL 靠的是同目录某一页上的 `parent: '/Repair'` —— 它是历史形状的逃生口，
不是新页面的写法。新目录按文件夹名推导即可。

### 递归嵌套（不是只有两层）

`parentName` 指向的是「树上的某个节点」，不是「一级目录名」。所以目录套目录、页面套页面都成立：

```vue
<!-- 运维中心(目录) → 设备(页面) → 巡检(页面) → 路线(页面) -->
<A v-meta="{ parentName: '运维中心', name: '设备' }" />
<B v-meta="{ parentName: '设备',     name: '巡检' }" />
<C v-meta="{ parentName: '巡检',     name: '路线' }" />
```

路径逐层拼接（`/yun-wei-zhong-xin/a/b/c`），按钮也能挂任意一层。`parentName` 不含 `/`；
要指定某一层的 URL 就给它写 `parent`（目录）或 `path`（目录 / 页面）。

### 按钮：只要是个组件就进权限管理

`el-button` 不需要任何标记就会进菜单目录（`type: 3`）：

- **名字 = 插槽文案**（已折叠空白、剥掉图标）；权限码来自 `v-if="$hasPermi([...])"` / `<Auth permi="...">`
  / `v-meta="{ permission: [...] }"`（多条用换行分隔，后端 `normalizedPermissions` 就是按行拆的）。
- **同名按钮**（两个 tab 各一个「编辑」）自动补 `@click` 片段区分：`#btn-bian-ji--openform-update-row-id`。
  分组后再改名，所以加一个新同名按钮**不会让已有按钮 id 漂移**。
- **权限码不是身份**：列表页的「删除」与「批量删除」常共用 `DELETE:/x/**`，拿它当 id 会把两个按钮并成一个。
- `sort` 按页面上的文档序（1..n），权限管理里按这个顺序排。
- **不采集**：文案是插值表达式（`{{ t('common.add') }}`）、只有图标没有文字、`el-radio-button`
  / `el-checkbox-button`（不是按钮）。这几种在构建日志里逐条点名。

#### 包装组件上的权限码：唯一按钮时自动下放

权限门写在包装组件上（`el-dropdown` 最典型）是有意义的：`v-if` 为假时整棵子树都不创建，
里面的按钮连 `setup()` 都不会跑：

```vue
<el-dropdown v-if="$hasPermi(['system:user:update-password', 'system:permission:assign-user-role'])">
  <el-button type="primary" link>更多</el-button>
</el-dropdown>
```

这一行采集为**一条**按钮：名字 `更多`（插槽文案），权限码是外面那两个。规则：

- 包装组件（非 `el-button` 的组件，含 `<template>`）上有权限码、且里面**恰好一个** `el-button` → 权限码下放给它；
- 里面的按钮自己也有权限门 → 用按钮自己的，包装组件的**不覆盖**（就近优先）；
- 包了**两个以上**按钮 → 说不清是谁的，不下放，构建日志点名到行，要求给具体按钮写 `v-meta="{ name: '…' }"`；
- 一个按钮都没有（整块区域受控，例如只读区）→ 也不会自动进目录，同样点名。

包装组件上写 `v-meta` 也是**同一行**，不是新的一条（和 `el-button` 上的覆盖语义一致）：

```vue
<!-- 一行：名字「更多操作」，权限码 outer:code，@click 仍是按钮自己的 -->
<el-dropdown v-meta="{ name: '更多操作' }" v-if="$hasPermi(['outer:code'])">
  <el-button link>更多</el-button>
</el-dropdown>
```

- 包装层与按钮都写了 `v-meta` → 按钮赢（就近优先）；嵌套多层包装时里层赢；
- 包装层包了多个按钮 → **不合并**，包装层自己是一行（你说的「更多操作」，里面的按钮各算各的）；
- 页面锚点自己不算包装层（整页只有一个「新增」按钮时，页面不会因此改名叫那个按钮）。

`<template>` 也算包装层（它本来就是透明层，不会自己成为一行权限项）。这一条对迁移很重要 ——
把权限门提到 `<template>` 上是最省事的改法：

```vue
<template v-if="$hasPermi(['inspection:route:add'])">
  <el-button @click="handleAdd">新增</el-button>
</template>
```

#### 逃生舱：`el-button` 上的 `v-meta` 是「覆盖值」

插值文案 / 纯图标按钮读不出名字，只在这类按钮上补一个 `name` 就够了 —— 其余字段照旧可以不写：

```vue
<el-button v-if="$hasPermi(['inspection:route:export'])" v-meta="{ name: '导出' }" @click="exportExcel">
  <Icon icon="ep:download" /> {{ t('common.export') }}
</el-button>
```

- **一个按钮只产出一行**：`v-meta` 不会另造一条声明，它只是把同一行的名字/权限码/排序换成人写的值
  （老版本这里会重复出两行，`metaId` 还不一样）。
- 能覆盖的字段与页面上完全一致：`name` / `permission` / `order` / `visible`（`hidden`）等；
  `v-meta:id` 也能写，用来钉死身份。
- `page: true` / `directory: true` 在 `el-button` 上没有意义 → **直接构建失败**，不会静默忽略。
- 只写 `permission` 不写 `name` 时，文案读不出来照样跳过（名字不能猜）。

整页不想自动采集按钮：页面根标记写 `button: false`。这时**手写 `v-meta` 的按钮仍然采集**
（`button: false` 关的是「自动」，不是「意图」）。

### 页面壳：锚点在子组件上也能采到按钮

有的页面把锚点放在壳组件上，按钮写在那个组件文件里：

```vue
<!-- system/menu/index.vue -->
<script setup lang="ts">
import MenuManagement from './MenuManagement.vue'
</script>
<template>
  <MenuManagement v-meta="{ name: '视图管理' }" />
</template>
<!-- 按钮在 MenuManagement.vue 里，靠插槽文案采集，那边不用写任何 v-meta -->
```

触发条件三合一，缺一个就不跳转（猜错会把别人的按钮挂到这一页，比漏采危险）：

1. 锚点节点**自闭合 / 没有任何子节点**（带插槽的 `<ContentWrap v-meta>…<el-button/>…</ContentWrap>`
   里按钮就在本文件，不需要也不允许跨文件）；
2. 该组件是 `import X from './Y.vue'` 的**相对路径**导入（别名 `@ui-kit/...`、异步组件一律不猜，
   只在构建日志里点一句）；
3. 目标文件**自己没声明页面**（否则它已经是独立菜单，再当按钮来源会让同一批按钮挂两处）。

壳里的按钮按文档序接在**本文件按钮之后**排 `sort`，并且归属到锚点那一页（不是壳组件的文件路径）。

### 页面身份：`v-meta:id` 可以省了

身份优先级：`v-meta:id` > 组件路径（`iot/alert/config/index` → `iot-alert-config`）> 名字拼音。
组件路径来自文件位置，**改中文名不会改身份**；只有挪文件或改文件名才会。

保留下来的五处老锚点（后端已存的行）不要动：`assets`、`Fault-faultList`、`Fault-faultList-detail`、`menu`、`runtime-data`。

**为什么不拿 `data-source-loc` 当唯一标识**：它是「元素在源码里的行:列」，三个原因都不能当身份 ——
① 同一位置换一个组件复用（复制粘贴页面、两个 tab 共用同一个区块）立刻撞成一条；
② 往上加一行注释，全页身份集体漂移，后端已存的覆盖与授权全部错位；
③ 它由 devtools 的 source locator 插件产出，是**排障标记**而不是业务声明，第三方页面包不带它。

### 冲突一律构建失败（不静默挑一个）

- 同一个中文名两个目录 / 两个文件夹名撞成同一路径 → 目录声明冲突
- 两条页面落到同一个 URL → 页面路径重复
- 页面挂 `parent` 但该路径没有中文名 → 要求补 `parentName`
- 同一个中文目录被两页写成不同 `parent` → 点名两个文件
- 按钮没有所属页面、或显式 id 重复且内容不同 → 构建失败

拼音来自 `pinyin-pro`，从**宿主根**沿目录链找（宿主 `package.json` 声明并真的装上，本包不引入依赖）。
只用 `createRequire` 解析是不够的：它在失败时会回落到 `NODE_PATH` 与全局目录，于是「本机某个仓库
装了」会被当成「宿主装了」——本地绿、干净检出红。文件夹名全是 ASCII 的项目永远不会加载它
（约定走文件位置，不需要拼音）；只有中文文件夹 / 中文文件名 / 页面直接躺在根下时才解析，
缺了会报错并给出「装 pinyin-pro」或「把文件夹改成 ASCII / 显式写 path」两条出路。

`./page-packages` 提供依赖发现（**有页面目录就算页面包**，`pages.ts` 可选），`./menu-catalog` 提供纯构建采集，`./installed-menus` 裁剪未安装组件与空目录。包发布时须携带 Vue 源文件；`pageCatalog()` 同样处理 node_modules 中显式选装的包。

宿主使用 `src/pages` 或多个生成目录时，传入 `pageCatalog({ hostViews: ['src/pages', 'src/views'] })`；页面注册与菜单扫描共用这些根目录，组件路径相对各自根目录，重复路径会报错。复用包按页面目录约定（`frontend/views`，历史布局 `src/views`）发现，不要求 `/pages` 导出。仓库以 submodule 固定源码时可用 `file:` 依赖，在远端流水线先构建本包 `dist`，不复制页面或编译器。

宿主已有专用工作台时，可通过 `hostOverrides: ['scada/screen/index']` 显式替换包的同路径页面。未声明的重复路径仍报错，不允许两个包悄悄相互覆盖。

## 页面菜单锚点

模板最外层写 `v-meta` 的元素就是页面锚点，所以 `page: true` 与 `v-meta:id` 都可以省。一个页面通常只剩两行：

```vue
<ContentWrap v-meta="{ parentName: '巡检管理', name: '巡检路线' }">
  <!-- 按钮连 v-meta 都不用写：文案就是名字，v-if 里的 $hasPermi 就是权限码 -->
  <el-button v-if="$hasPermi(['inspection:route:add'])" @click="handleAdd">新增</el-button>
</ContentWrap>
```

- `parentName` 是**父级的中文名**，可以递归多层：目录、页面都能当父级，不限于两层。
- **URL 由文件位置决定**：页面段取自己的文件/文件夹（`Inspection/line/index.vue` → `/inspection/line`），
  目录段取这一组页面共用的文件夹（`Inspection/` → `/inspection`）。所以页面只用写 `name` + `parentName`。
- `hidden` / `permission` 写在**这一页自己的 `v-meta`** 里；
  页面形状（`layout` / `mobileFooter` / `keepAlive`）写在**同文件的 `defineOptions`** 里。
  `path` / `parent` 是逃生口（历史地址、文件夹表达不出想要的 URL 时）才写。字段清单见前面的「字段注册表」。
- `v-meta:id` 只在**后端已存了这条行**、需要钉住时保留；新页面不用写。

`path` / `parent` 不写不等于「不确定」：URL 已经由目录结构定了。改中文菜单名不改 URL、也不丢授权；
要改 URL 就挪文件夹（或显式写 `path` / `parent`）。

代码提供身份、组件定位与初始默认值；界面保存的元数据优先，保存与默认值相同的字段也固定为人工覆盖。
宿主按后端生效路径装配路由，不用组件路径回退。CLI 和前端生成器只输出依赖/模板锚点，不生成菜单 SQL 或复制页面。

## 运行期插件（`.stdplug`）菜单声明

二进制插件的页面在运行期由 `registerPage(ctx, { id, title, icon, menu, mount })` 注册，
宿主构建时拿不到 `.vue` 源码，`v-meta` 扫描覆盖不到它们。插件在 `menu` 里声明层级与权限，
宿主用 `collectPluginMenus()` / `mergePluginMenuCatalog()` 把它们翻译成与 `v-meta` 同形的
`MenuDeclaration`，再并入 `MenuCatalog` 同步给后端 —— 菜单树、角色授权、`permission` 权限码
都和源码页面走同一条路。

```ts
// 插件 frontend/plugin.ts
registerPage(ctx, {
  id: 'notice',
  title: '公告管理',
  icon: 'bell',
  menu: {
    parentName: '系统管理',          // 同名目录直接挂上去；数组表示多级目录
    path: '/system/notice',          // 缺省为父目录路径 + id
    order: 10,
    hidden: false,
    permission: 'system:notice:view',
  },
  actions: [
    { id: 'add', name: '新增', permission: 'system:notice:add' },
  ],
  mount(target) { /* … */ },
})
```

```ts
// 宿主同步前把插件声明并入构建期目录
import { mergePluginMenuCatalog } from '@zjarlin/permission-meta/plugin-menus'

const catalog = mergePluginMenuCatalog(buildCatalog, runtimePlugins.map(plugin => ({
  pluginId: plugin.id,
  pages: plugin.pages,
})))
await sync({ catalog, sink })
```

- 页面 `metaId` 为 `${pluginId}:${pageId}`、`component` 为 `${pluginId}/${pageId}`；
  目录 `metaId` 为 `directory:${fullPath}`，与 `v-meta` 推导出的目录相同，所以能挂到已有目录下。
- 页面的 `actions` 生成 `type: 3` 按钮行，`metaId` 为 `${pluginId}:${pageId}#btn-${action.id}`（与 `v-meta` 按钮的 `#btn-` 约定一致）、
  `parentMetaId` 指向页面；`permission` 原样落库，管理端按它给角色授权。
- `parentName` 对应的目录不存在时，必须给页面写显式 `path`（如 `/system/notice`）让路径前缀可推导；
  本模块不猜拼音。已有同名/同路径目录直接复用，同名不同路径或同路径不同名会报错。
- 同 `metaId` 同内容的声明重复合并是幂等的；`metaId`、`component` 或路径冲突直接抛错，
  不会静默覆盖。
- 宿主还要把页面的 `mount` 用 `@zjarlin/layout` 的 `MountPage`（key = `${pluginId}/${pageId}`）
  注册进 `Page` token，路由才能按菜单行的 `component` 找到运行期页面。插件 `menu` 的字段契约
  在 `@zjarlin/plugin-sdk/frontend` 的 `PageMenu`，本模块的 `PluginPageMenu` 与之结构兼容。

## 扩展点：资源贡献者（Spring 风格生命周期）

`pageCatalog()` 不再把「菜单」写死在采集器里。任何资源类型（动作、接口、字典……）实现
`CatalogExtension`，通过 `pageCatalog({ extensions })` 注册即可；内置菜单扩展始终先执行。

| 回调 | 时机 | Spring 类比 |
| --- | --- | --- |
| `beforeScan(ctx)` | 扫描任何文件前，适合拉远端契约/重置状态 | `ApplicationStartedEvent` |
| `scanFile(file, ctx)` | 每个 `.vue` 解析后返回增量 | `BeanPostProcessor.postProcessAfterInitialization` |
| `afterScan(draft, ctx)` | 全部文件扫描完，适合跨文件合并/校验 | `ContextRefreshedEvent` |
| `transform(draft, ctx)` | 生成快照前，可裁剪或补声明 | `BeanPostProcessor.postProcessBeforeInitialization` |
| `beforeEmit(snapshot, ctx)` | 写盘/上报前 | `ApplicationReadyEvent` 前 |
| `afterEmit(snapshot, ctx)` | 写盘/上报后 | `ApplicationReadyEvent` |

- `order` 等价 `@Order`，小的先执行；同一实例在一次构建里复用，跨文件状态在 `beforeScan` 自行重置。
- `beforeScan/scanFile/afterScan/transform` 在 Vite 的 `load` 与 `generateBundle` 中各跑一次，必须幂等；真正的副作用（上报/写额外文件）放在 `emit`（仅 `generateBundle` 执行一次）。
- `CatalogDraft.addMenu` 是唯一写入口：同一 `metaId` 内容不同立即失败，后写不能覆盖。
- 扩展附加数据用 `addMetadata(key, value)`；只出现在 `virtual:page-catalog` 的 `metadata`，
  不进入后端菜单载荷（`CatalogSnapshot` 与 `MenuCatalog` 分离）。

```ts
// 消费方只实现接口，不修改本包的采集实现
import type { CatalogExtension } from '@zjarlin/permission-meta/catalog'

const actions: CatalogExtension = {
  name: 'actions',
  order: 100,
  scanFile(file) {
    if (file.ast === undefined) return
    return { menus: collectActions(file) }
  },
  afterScan(draft) {
    // 跨文件校验：例如动作必须指向已声明的页面
  },
}

// vite.config.ts
pageCatalog({ extensions: [actions] })
```

## 同步端口：交调接口由宿主实现

包不绑定 `/system/menu/metadata/sync`，也不依赖 axios。宿主实现 `CatalogSink`，用
`createCatalogSync` 挂生命周期：

```ts
import { createCatalogSync } from '@zjarlin/permission-meta/sync'

const sync = createCatalogSync({
  catalog,
  // 运行期插件的菜单声明每次 run() 现取，和构建期 catalog 合并后再提交
  runtimePlugins: () => installedPlugins.map(plugin => ({ pluginId: plugin.id, pages: plugin.pages })),
  sink: {
    save: (payload) => request.post({ url: '/system/menu/metadata/sync', data: payload }),
  },
  hooks: {
    beforeSync: (payload) => payload,       // 补构建号、裁剪字段
    afterSync: (result) => { /* 刷新缓存 */ },
    onError: (error) => { /* 上报；仍会抛出 */ },
  },
  shouldSync: () => session.roles.includes('super_admin'),
})

await sync.run()
```

`run()` 并发共享同一次提交；`shouldSync=false` 直接返回 `false`。失败先执行 `onError`，再把异常抛给调用方。
