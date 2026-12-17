<script setup lang="ts">
// 顶栏的深色/浅色切换。
//
// 与设置抽屉的「深色模式」开关、登录页的同一个按钮改的是**同一份宿主偏好**
// （`settings.dark`）：这里不持有状态，也不在本地存第二个 `dark`。
//
// 本组件由 `LayoutHeaderThemeCompiletimePlugin` 通过 `contribute()` 装进
// `LayoutHeaderContribution`（`theme-header.ts`），`ShellHeader` 只是按 `order` 渲染，
// 壳里不再有写死的主题按钮 —— 与租户选择器、插件市场入口走同一条路。
//
// 单元素根节点：`ShellHeader` 会给每条贡献透传 `class`（`contribution.className`），
// 根节点若是 `v-if` 的注释或 fragment，Vue 会报「Extraneous non-props attributes」
// 并且 class 静默丢失。
import { Moon, Sunny } from '@element-plus/icons-vue'
import { service } from '../../kernel/registry'
import type { Settings } from '../settings'
import { t } from '../layout/menuIcons'
const settings = service<Settings>('std:settings')
</script>

<template>
  <button
    class="icon-button theme-toggle-button"
    :aria-label="t(settings.dark ? 'app.lightMode' : 'app.darkMode')"
    :title="t(settings.dark ? 'app.lightMode' : 'app.darkMode')"
    @click="settings.dark = !settings.dark"
  >
    <ElIcon>
      <Sunny v-if="settings.dark" />
      <Moon v-else />
    </ElIcon>
  </button>
</template>
