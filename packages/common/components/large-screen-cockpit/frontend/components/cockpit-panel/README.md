# CockpitPanel

首屏面板：按用户偏好选出「当前驾驶舱」，把它交给对应的**呈现器**渲染。

面板本身不取数、不认识画面：它只做四件事 —— 取出全部呈现器、读当前选择、
按 [`resolveCockpitView`](../../../shared/resolve.mjs) 决定画谁、把 `code` 交给那个呈现器。

## 用法

```vue
<script setup lang="ts">
import { CockpitPanel } from '@zjarlin/large-screen-cockpit'
defineOptions({ name: 'ApplicationHome' })
</script>

<template>
  <CockpitPanel v-meta="{ name: '首页', path: '/home', keepAlive: false }" bare />
</template>
```

`v-meta` 仍写在这个页面的根元素上：菜单声明属于**页面**，不属于面板。
面板把它透传到自己的根 `<section>`（`inheritAttrs` 默认打开）。

| prop   | 类型      | 默认    | 说明 |
| ------ | --------- | ------- | ---- |
| `bare` | `boolean` | `false` | 去掉内边距与最小高度，给「整页就是一张大屏」的宿主用 |

## 尺寸契约：渲染器自己决定主轴尺寸

面板给渲染器的容器是 `flex: 1 1 auto` + `min-height: 0`，**不是** `flex: 1`
（后者的 `flex-basis: 0%` 会盖掉渲染器自己声明的 `height`，因为 flex 主轴尺寸优先看
`flex-basis`，与子元素的 `height` 无关）。

两个用法因此各自成立：

| 宿主 | 谁提供高度 |
| --- | --- |
| 首屏（`.app-content` 定高，`bare`） | 面板的 `height: 100%` |
| 独立运行态（发布页 `?mode=run`，页面自己写 `height: 100dvh`） | 渲染器自己 |

真实事故（2026-12-02）：这条曾经是 `flex: 1`，1920×1080 的大屏在 `?mode=run` 下只渲染出
390px 高，下半屏空白 —— 而首屏验收、类型检查、构建全绿（首屏走的是「填满内容区」那条路，
不依赖子元素声明视口高度）。回归测试：`tests/panel-css.test.mjs`（静态契约）与
`ui/scripts/verify-published-pages.mjs` 的「独立运行态吃满视口」一条（浏览器实测）。

## 三种状态

| 状态 | 条件 | 界面 |
| --- | --- | --- |
| `canvas` | 偏好指向的呈现器已安装 | 渲染它选中的画面 |
| `fallback` | 没选过 / 选中的呈现器已卸载 | 渲染第一个带 `defaultSelection` 的呈现器；卸载时顶部一条警告说明缺了哪一个 |
| `empty` | 没有能当默认的呈现器 | 空态 + 「去插件市场安装」提示 |

「选中的呈现器被卸载」不落到空态：呈现器是插件、可以随时装卸，
卸载一个插件不该让首屏整块消失；但也不能装作没事，所以警告条把原因说出来。

## 为什么没有截图

这个组件的全部内容由**外部呈现器**决定：独立截图只会拍到本仓某个业务包的大屏，
读组件文档的人会误以为那张图是面板自己的样子。

界面验收随宿主执行：`#/home` 的三种状态（正常画面 / 呈现器缺失 / 一个呈现器都没有），
以及在设置中心切换驾驶舱后首屏当帧跟着换。
