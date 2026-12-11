# OkmNavBar（移动端导航栏）

移动端页面的通用导航栏：左侧返回、中间标题。写在 `mobile-components/` 下是因为它只服务
移动壳（`layout: 'mobile'`）的页面，不属于后台桌面的通用件。

组件不 import `vant`：Vant 由宿主的 `VantCompiletimePlugin` 全局注册，包内用
`resolveComponent('van-nav-bar')` 探测。探测不到时**渲染空导航栏、不抛错**——
与 `MobileLayout` 探测 `van-tabbar` 是同一模式，缺组件不会让整页白屏。

## 用法

```vue
<script setup lang="ts">
import OkmNavBar from '@zjarlin/components/mobile-components/okm-nav-bar/index.vue'

defineOptions({ name: 'ProfileEditMobile', layout: 'mobile' })
</script>

<template>
  <OkmNavBar title="编辑资料" />
</template>
```

带参数跳转时把返回行为交给宿主，组件不再 `router.back()`：

```vue
<OkmNavBar title="我的" :on-click-back="() => router.push('/mobile/home')" />
```

## Props

| prop | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `title` | `string` | — | 导航栏中间的标题文案（必填） |
| `hideBack` | `boolean` | `false` | 隐藏左侧返回箭头（首页 / 根页面） |
| `onClickBack` | `() => void` | — | 自定义返回；不传时组件内 `router.back()` |

组件只透传这几个值，`fixed` / `placeholder` / `safe-area-inset-top` 是写死的（移动壳的统一行为）。

## 为什么没有截图

没有截图：它渲染的是 `van-nav-bar`，需要移动壳 + Vant 全局注册 + 真实路由栈才有意义。
静态截图只会拍到「宿主装了 Vant 的那一版」，读文档的人会误以为这就是组件自己的样式。
验收随宿主执行：`#/mobile/edit`（返回键与标题）与移动壳底栏同屏对照。
