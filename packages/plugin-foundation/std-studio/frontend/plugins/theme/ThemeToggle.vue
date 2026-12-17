<script setup lang="ts">
// 顶栏的深色/浅色切换。
//
// 与设置抽屉的「深色模式」开关、登录页的同一个按钮改的是**同一份宿主偏好**
// （`settings.dark`）：这里不持有状态，也不在本地存第二个 `dark`。
//
// 本组件由 `theme` 插件通过 `contribute()` 注册到 `std:layout` 的 header 槽位，
// `ShellHeader` 从注册表取出并渲染；壳里不再有写死的主题按钮 —— 与插件市场入口走同一条路。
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
