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
