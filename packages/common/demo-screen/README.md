# 最小 v-meta 页面示例包

演示「studio 页面包 → 宿主菜单 → 后台接口」的最小闭环。包名 `@zjarlin/demo-screen-ui`，
入口 `pages.ts`，不产出 `dist/`。

## 是什么 / 解决什么问题

它是写新页面包时可以直接照抄的最小样本：一个 `v-meta` 页面锚点 + 一个调用后台接口的屏幕组件。
看完就能知道「页面包要长什么样、凭什么能出现在宿主侧栏里」。

三要素缺一不可：

1. **被宿主依赖** —— `ui/package.json` 的 `dependencies` 里显式安装本包（workspace 依赖）；
2. **页面写了 `v-meta`** —— 模板最外层那个标记就是页面锚点，只写 `parentName` + `name` 就够；
3. **管理员会话同步过后端菜单** —— 平台管理员登录时把清单同步给后端，之后从后端生效菜单装配路由与侧栏。

## 文件清单

| 文件 | 职责 |
| --- | --- |
| `pages.ts` | 包入口：`export const pages = import.meta.glob('./src/views/**/*.{vue,tsx}')` |
| `src/views/demo/screen/index.vue` | 页面锚点：`v-meta="{ parentName: '示例', name: '示例屏幕' }"`（另带 `path` / `parent` 钉住目录 URL） |
| `src/views/demo/screen/DemoScreen.vue` | 展示组件：进入页面后调用一次后台接口并渲染结果 |
| `src/views/demo/screen/api/demoScreen.ts` | 接口封装：`import request from '@ui-kit/http'`，由宿主注入传输层；与该页面同一切片，不放 `src/api/` |

锚点长这样：

```vue
<template>
  <DemoScreen
    v-meta="{
      parentName: '示例',
      name: '示例屏幕',
      path: '/demo/screen',
      parent: '/demo'
    }" />
</template>

<script setup lang="ts">
import DemoScreen from './DemoScreen.vue'

defineOptions({ name: 'DemoScreenPage' })
</script>
```

| `v-meta` 字段 | 含义 |
| --- | --- |
| `parentName` | 父目录的**中文名**，只写它就会自动建虚拟目录（目录 URL 走拼音）。可递归多层，目录与页面都能当父级 |
| `name` | 菜单显示名；页面**必须**写（它同时是路径的来源） |
| `componentName` | **不用写**：路由记录名取上面的 `defineOptions({ name })`（`DemoScreenPage`），给 `<router-link :to="{ name }">` 用。写进 `v-meta` 会告警，且与 `defineOptions` 不一致时构建失败 |
| `icon` / `order` | **不要写**：侧栏图标与排序以后端菜单配置为准（管理员界面的图标选择器 + 拖拽排序）。写了会告警，值只作为库里还没有这条菜单时的首扫默认值 |
| `path` / `parent` | **只在目录锚点页写**：这条页面钉住整个目录的 URL，同组其他页面只写 `parentName` 就自动复用。本包是「示例」目录的锚点，所以保留 |

`page: true`、`v-meta:id`、`group` 都不用写：模板最外层第一个 `v-meta` 元素就是页面锚点，
身份由组件路径推导，`group` 是 `parentName` 的旧别名。

`component` 不由手写：扫描时按 `/src/views/` 之后的相对路径去扩展名得出，示例即 `demo/screen/index`，
它同时是页面注册表的 key。所以**文件放哪，`component` 就定了**。

`parentName` 与 `path` / `parent` 的分工：`parentName` 声明虚拟目录的**中文名**，目录 URL 由中文名转拼音得出
（默认就是 `/shi-li`）；`path` + `parent` 只在**目录锚点页**写一次，用来把整组 URL 钉成想要的样子（这里钉成
`/demo` + `/demo/screen`），同组其余页面只写 `parentName` 就自动复用。显式写的 `path` / `parent` 永远优先于推导值。

## 菜单为什么能出现在左侧

宿主 `pageCatalog()` 只在 `package.json.dependencies` 里（不是 `devDependencies`）显式安装了本包时才会发现它，
而且必须能从包清单的 `exports['./pages']` 找到入口 —— 本包这两条都在 `package.json` 里写好了：

```json
{
  "exports": { ".": "./pages.ts", "./pages": "./pages.ts", "./src/*": "./src/*" }
}
```

发现之后：

1. 扫描 `index.vue` 的 `v-meta`，得到菜单默认值（名称 / 路径 / 父目录路径与目录中文名 / `component`）；
2. 用 `component`（这里是 `demo/screen/index`）在页面注册表里定位组件；
3. 平台管理员登录时宿主把清单同步给后端 `/system/menu/metadata/sync`，之后从后端生效菜单装配路由与侧栏。

## 接口约定

- 页面包不直接 import 宿主 `@/api`，统一走 `@ui-kit/http` 门面；宿主在 `ui/src/config/axios` 里 `configureHttpClient()` 注入。
- 示例用匿名可读的 `/system/captcha/config`，不依赖登录态；换成业务接口时把 `url` 换成 `@zjarlin/system-api/**` 里的模块即可。

```ts
import request from '@ui-kit/http'

/** 后台公开配置的返回结构；示例只读取最少的几个字段。 */
export interface DemoConfigVO {
  enabled?: boolean
  type?: string
}

export const getDemoConfig = () => {
  return request.get<DemoConfigVO>({ url: '/system/captcha/config' })
}
```

`DemoScreen.vue` 在 `onMounted` 里调一次 `load()`，失败只写 `error` 提示、不抛；「重新请求」按钮复用同一个函数。

## 与宿主的关系 / 边界

| 归本包 | 归宿主 |
| --- | --- |
| 页面锚点、展示组件、接口封装 | 发现包、解析 `v-meta`、装配路由与侧栏 |
| 自己这一片的 `api/`（与页面同目录） | `@ui-kit/http` 的真实传输层（`configureHttpClient()`） |
| — | 把菜单清单同步给后端 `/system/menu/metadata/sync` |

本包 `peerDependencies` 是 `vue` / `element-plus` / `@zjarlin/ui-kit@workspace:*`，一律由宿主提供，
不安装第二份。换路径不用改任何字段（`component` 按文件位置推导）；改 `defineOptions({ name })` 也只需改这一处，
路由记录名会自动跟着变，不用在 `v-meta` 里同步任何东西。

## 验证

```bash
cd ui && corepack pnpm typecheck && corepack pnpm dev
```

构建时锚点写错会直接抛错并指出 `文件:行`，而不是静默少一个菜单。已知的硬失败：

| 写错的地方 | 报错 |
| --- | --- |
| `path` 不是绝对路径 | `v-meta 的 path 必须是绝对 path（以 / 开头）` |
| `parent` 不是绝对路径 | `v-meta 的 parent 必须是绝对 path（以 / 开头）` |
| `group`/`parentName` 里写了 `/` | `parentName 是另一个节点的中文名（如 '巡检管理'），不是路径` |
| 页面没写 `name` | `页面 v-meta 必须声明 name（它同时是路径的来源）` |
| 同一个文件声明了两个页面 | `同一个文件声明了多个页面` |
| 两个目录抢同一个中文名或同一个路径 | `目录声明冲突：…` |
| 父级成环 | `菜单父级成环` |
| `component` 与 `/pages` 导出对不上 | `页面锚点没有通过 /pages 导出: <component>` |

跑起来后确认三件事：侧栏出现「示例 / 示例屏幕」、点进去卡片渲染出 `/system/captcha/config` 的返回值、
点「重新请求」时间戳刷新。
