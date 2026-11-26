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
| `pages.ts` | 包入口：`export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')` |
| `frontend/views/demo/screen/index.vue` | 页面锚点：`v-meta="{ parentName: '示例', name: '示例屏幕' }"`（只写这两项；目录 URL 在宿主 `directories`，本页没有要覆盖的功能字段） |
| `frontend/views/demo/screen/DemoScreen.vue` | 展示组件：进入页面后调用一次后台接口并渲染结果 |
| `shared/index.ts` | 契约：`DemoConfigVO` + `DemoConfigService`（token）。页面只从这里取类型与服务 |
| `shared/api.ts` | HTTP 默认实现：`HttpDemoConfigService` 用 `@inject(HOST_REQUEST_CLIENT)` 取传输层，页面不碰 |

锚点长这样：

```vue
<template>
  <DemoScreen v-meta="{ parentName: '示例', name: '示例屏幕' }" />
</template>

<script setup lang="ts">
import DemoScreen from './DemoScreen.vue'

defineOptions({ name: 'DemoScreenPage' })
</script>
```

| `v-meta` 字段 | 含义 |
| --- | --- |
| `parentName` | 父目录的**中文名**，只写它就会自动建虚拟目录。目录 URL 由同目录某一页的 `parent` 钉住（本例就在本页：`parent: '/demo'`），没人钉才退回中文名拼音。可递归多层，目录与页面都能当父级 |
| `name` | 菜单显示名；页面**必须**写。它不参与 URL：页面段由文件位置推导（要钉死就写本页的 `path`） |
| `componentName` | **不用写**：路由记录名取上面的 `defineOptions({ name })`（`DemoScreenPage`），给 `<router-link :to="{ name }">` 用。写进 `v-meta` 会告警，且与 `defineOptions` 不一致时构建失败 |
| `icon` / `order` | **不要写**：侧栏图标与排序以后端菜单配置为准（管理员界面的图标选择器 + 拖拽排序）。写了会告警，值只作为库里还没有这条菜单时的首扫默认值 |
| `parent` | 父目录的**绝对 URL**。一个目录里只在**一页**上写（本例就这么钉住 `/demo`），同目录其余页面只写 `parentName` |
| `path` / `hidden` / `disabled` / `button` / `permission` / `keepAlive` / `alwaysShow` / `mobileScreen` | 页面自己的功能字段，**就写在这个 `v-meta` 里**（没有旁路配置表）。字段清单见 `permission-meta/frontend/catalog/meta-fields.ts` |

`page: true`、`v-meta:id`、`group` 都不用写：模板最外层第一个 `v-meta` 元素就是页面锚点，
身份由组件路径推导，`group` 是 `parentName` 的旧别名。

`component` 不由手写：扫描时按 `/frontend/views/` 之后的相对路径去扩展名得出，示例即 `demo/screen/index`，
它同时是页面注册表的 key。所以**文件放哪，`component` 就定了**。

`parentName` 与 `parent` 的分工：`parentName` 声明「挂到哪个中文目录」，`parent` 声明「这个目录的 URL 是什么」。
两者写在同一页上（本例 `parentName: '示例', parent: '/demo'`），其余页面只写 `parentName` 跟着走。
目录 URL 属于应用的路由命名空间，写一处是为了只有一个落点：两页写不同 `parent` 会直接构建失败，
钉住那页被删掉时 `feature-package-check` 第九条会报出来。本页自己的段由文件位置推导
（`demo/screen/index` → `/demo/screen`）。确实要把某页 URL 钉死时，写那一页的 `path`。

## 菜单为什么能出现在左侧

宿主 `pageCatalog()` 只在 `package.json.dependencies` 里（不是 `devDependencies`）显式安装了本包时才会发现它，
而且必须能从包清单的 `exports['./pages']` 找到入口 —— 本包这两条都在 `package.json` 里写好了：

```json
{
  "exports": { ".": "./pages.ts", "./pages": "./pages.ts", "./frontend/*": "./frontend/*" }
}
```

发现之后：

1. 扫描 `index.vue` 的 `v-meta`，得到菜单声明的全部字段（名称 / 父目录中文名 / 目录 URL /
   `component`）；
2. 用 `component`（这里是 `demo/screen/index`）在页面注册表里定位组件；
3. 平台管理员登录时宿主把清单同步给后端 `/system/menu/metadata/sync`，之后从后端生效菜单装配路由与侧栏。

## 接口约定

- 页面不 import 宿主 `@/api`，也不 import `@zjarlin/http` 的请求门面：它 `useService(DemoConfigService)` 取 token，请求由 `shared/api.ts` 的 `HttpDemoConfigService` 发出，传输层是宿主绑定的 `HOST_REQUEST_CLIENT`。换数据源（演示数据、内存桩）只换 provider，页面一行不改。
- 示例用匿名可读的 `/system/captcha/config`，不依赖登录态；换成业务接口时把 `url` 换成 `@zjarlin/http` 之外的业务入口（本仓是各功能包 `shared/index.ts` 的服务契约）即可。

```ts
// shared/index.ts —— 契约（抽象类即运行时 token），页面只从这里取。
export interface DemoConfigVO {
  enabled?: boolean
  type?: string
}

export abstract class DemoConfigService {
  abstract getConfig(signal?: AbortSignal): Promise<DemoConfigVO>
}
```

```ts
// shared/api.ts —— 默认实现，`exports['./di']` 指向它；传输层从容器取。
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { DemoConfigService, type DemoConfigVO } from './index.ts'

@Single(DemoConfigService)
export class HttpDemoConfigService extends DemoConfigService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) { super() }
  getConfig(signal?: AbortSignal) {
    return this.request.get<DemoConfigVO>({ url: '/system/captcha/config', signal })
  }
}
```

不要写成 `import request from '@zjarlin/http'` 再导出一个 `getDemoConfig()`：那等于把「进程里只有一份
请求单例」写死进包，独立预览与 sidecar 换数据源时只能改包源码。

`DemoScreen.vue` 在 `onMounted` 里调一次 `load()`，失败只写 `error` 提示、不抛；「重新请求」按钮复用同一个函数。

## 与宿主的关系 / 边界

| 归本包 | 归宿主 |
| --- | --- |
| 页面锚点、展示组件、接口封装 | 发现包、解析 `v-meta`、装配路由与侧栏 |
| 自己这一片的契约与默认实现（`shared/index.ts` + `shared/api.ts`） | `@zjarlin/http` 的真实传输层（容器键 `HOST_REQUEST_CLIENT`，由宿主 `ui-kit/di` 绑定） |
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
| `group`/`parentName` 里写了 `/` | `parentName 是另一个节点的中文名（如 '巡检管理'），不是路径` |
| 页面没写 `name` | `页面 v-meta 必须声明 name（它同时是路径的来源）` |
| 同一个文件声明了两个页面 | `同一个文件声明了多个页面` |
| 两个目录抢同一个中文名或同一个路径 | `目录声明冲突：…` |
| 父级成环 | `菜单父级成环` |
| `component` 与 `/pages` 导出对不上 | `页面锚点没有通过 /pages 导出: <component>` |

锚点里写字段**构建不报错**，但拼错了也不报错（未登记字段值原样透传）。拦住拼写错误的是仓库门禁
`node studio/scripts/feature-package-check/cli.mjs` 第 9 条：它从
`permission-meta/frontend/catalog/meta-fields.ts` 抽字段清单逐键校验，报错会点名组件路径、
那个键，并指路 `registerMetaField()`。

跑起来后确认三件事：侧栏出现「示例 / 示例屏幕」、点进去卡片渲染出 `/system/captcha/config` 的返回值、
点「重新请求」时间戳刷新。
