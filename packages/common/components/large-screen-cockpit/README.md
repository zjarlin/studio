# 驾驶舱槽位（@zjarlin/large-screen-cockpit）

> 维护约束与真实入口见 [AGENTS.md](./AGENTS.md)；本文件只讲怎么用。

进系统先看到的那一屏 = **槽位在这里，画面在插件里**。本包只负责三件事：

1. 记住「当前驾驶舱是哪一份画面」（存用户偏好，`custom.cockpit`）；
2. 提供呈现器 SPI（`CockpitCanvasContribution`），谁都能注册；
3. 首屏面板 `CockpitPanel` 按选择渲染，**不实现任何画面渲染**。

| 组件 | 说明 |
| --- | --- |
| [`CockpitPanel`](./frontend/components/cockpit-panel/README.md) | 首屏面板：按选择渲染呈现器、空态与「呈现器被卸载」提示 |
| [`CockpitSettings`](./frontend/components/cockpit-settings/README.md) | 设置中心的「驾驶舱」页签：列画面、选画面、恢复默认 |

## 一分钟接入

### 1. 首屏用面板

```vue
<script setup lang="ts">
import { CockpitPanel } from '@zjarlin/large-screen-cockpit'
defineOptions({ name: 'ApplicationHome' })
</script>

<template>
  <!-- v-meta 仍写在这里：菜单声明属于页面，不属于面板 -->
  <CockpitPanel v-meta="{ name: '首页', path: '/home', keepAlive: false }" bare />
</template>
```

`bare` 用于「整页就是一张大屏」：去掉内边距与最小高度，让呈现器占满内容区。

### 2. 做一个呈现器（在**业务包**里）

```ts
import { Single } from '@zjarlin/cordis-ext/frontend'
import { CockpitCanvasContribution } from '@zjarlin/large-screen-cockpit'
import MyCanvas from './MyCanvas.vue'

@Single(CockpitCanvasContribution)
export class MyCanvasContribution extends CockpitCanvasContribution {
  readonly id = 'my-app/my-canvas'
  readonly title = '我的大屏'
  readonly component = MyCanvas
  // 没选过驾驶舱时画它；省略 = 这个呈现器不参与回落
  readonly defaultSelection = { kind: this.id, code: 'main', title: '主画面' }

  async options() {
    // 只回「能当驾驶舱的画面」；无权访问时直接抛错，面板会把原因显示出来
    return readMyScreens()
  }
}
```

呈现器组件**只收一个 `code` prop**：面板不向它传容器、尺寸或任何上下文，
所以呈现器可以在任何宿主里单独渲染（独立预览、截图夹具、只读大屏）。

### 3. 从别的界面「设为驾驶舱」

```ts
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { CockpitSelectionPort } from '@zjarlin/large-screen-cockpit'

const cockpit = useService(CockpitSelectionPort)
cockpit.select({ kind: 'my-app/my-canvas', code: 'main', title: '主画面' })
```

## 换大屏 = 在插件市场装卸呈现器

呈现器是**插件**，不是编译进宿主的写死实现。当前仓里已有两条，各自一条市场条目：

| 市场条目 | 呈现器 `id` | 画面来源 | `defaultSelection` |
| --- | --- | --- | --- |
| 「组态发布画面」 | `scada/published-page` | 已发布画面（`scadaViews list` 里的发布页） | `home_overview` |
| 「画面工作台画面」 | `scada/live-screen` | 画面工作台里正在编辑的图纸（`editor === 'drawing'`） | **无** |

两条都是 `defaultEnabled: true` + `builtIn: false`：构建期就带上，但市场里能卸。
所以「下载插件即可替换大屏」在界面上的样子是：

- 卸掉「组态发布画面」→ 首屏回落到「画面工作台画面」（若已选过工作台画面则直接画它）；
- 两条都卸掉 → 首屏是空态，提示回市场安装；
- 装回来 → 首屏恢复，不用重启。

`scada/live-screen` **故意不给 `defaultSelection`**：它不参与「没选过时画谁」的竞争。
理由是这个呈现器画的是**任何人正在编辑的那张图纸**，把它当默认等于让某个人的临时稿
变成全员的首页。它只在用户明确选择后（画面工作台的「设为驾驶舱」或设置中心）才生效。

### 呈现器怎么写才「能装卸」

用 `createPluginMarketRegistration()` 包一条市场条目，`apply` 里 `ctx.di.contribute()`：

```ts
export default createPluginMarketRegistration({
  id: 'my-app/my-canvas',
  name: '我的大屏',
  defaultEnabled: true,
  builtIn: false,
  plugin: {
    name: 'my-app/my-canvas',
    inject: ['di'],
    apply(ctx) {
      ctx.di.contribute(CockpitCanvasContribution, new MyCanvasContribution())
    }
  }
})
```

**不要用 `@Single(CockpitCanvasContribution)`**：注解在模块求值期登记，随宿主进程存活，
卸载插件不会把画面摘掉。`contribute()` 绑定在当前插件 Fiber 上，卸载即摘除，
`useAll()` 会立刻重算 —— 这是「换一家实现」能成立的前提。

包的 `package.json` 必须导出 `"./cordis-plugin"` 且是本地路径；宿主的
宿主真实注册模块（`ui/src/host/registrations.ts`） 只扫**直接依赖**里的这个出口，漏了它市场里就没有这条。

## 三种首屏状态

| 状态 | 触发条件 | 界面 |
| --- | --- | --- |
| `canvas` | 偏好指向的呈现器已安装 | 渲染它选中的画面 |
| `fallback` | 没选过，或选中的呈现器已卸载 | 渲染第一个带 `defaultSelection` 的呈现器；卸载时额外提示缺了哪一个 |
| `empty` | 一个能当默认的呈现器都没有 | 空态 + 「去插件市场安装」提示 |

规则实现在 [`shared/resolve.mjs`](./shared/resolve.mjs)，有用例守着。

## 为什么选择存用户偏好，不存后台参数

「进系统先看哪一份画面」与主题、页签开关同类，属于用户可见的界面偏好：

- 不需要新表、新端点、新权限码（`/system/user/preferences/**` 已在跑）；
- 换人登录看到自己的驾驶舱，而不是全租户互相覆盖；
- 保存失败时回落默认值，不会让首屏变白。

需要「全租户统一指定驾驶舱」的部署，把 `CockpitSelectionPort` 换成读 `infra_config` 的实现即可；
面板与设置页一行不改（它们只依赖契约）。
