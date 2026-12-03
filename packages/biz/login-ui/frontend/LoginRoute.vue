<script setup lang="ts">
// 登录入口：**一套地址、两种排版**，由视口决定，不由 URL 决定。
//
// 以前 `/login` 与 `/m/login` 是两条路由，谁是移动端写在地址前缀里 —— 手机上打开
// `localhost:5173` 会先落到桌面版登录，用户得自己改地址；反过来桌面打开别人转发的
// `/m/login` 又是一屏单列纵排。现在两条地址都落在这里，选哪一套看断点：
//
// - 窄屏（`< md`，即 `<= 767.9px`，与 `styles/shell.css` 同一判据，来自 `@zjarlin/layout` 的
//   `MOBILE_QUERY`）→ `MobileLoginPage`（单列纵排，品牌区 + 圆角表单卡片）；
// - 其余 → `LoginPage`（双栏欢迎区）。
//
// 两套页面的**协议完全一致**：都读 `settings.login`、都提交同一个 `login()`，
// 只有排版不同。所以这里不需要任何「移动端登录逻辑」的分支。
//
// 切换断点时组件会重建，正在输入的账号密码随之清空 —— 桌面调试时拖窗口跨断点才会遇到，
// 且登录表单本来就不该把凭据留在内存里跨形态传递。
import { useIsMobile } from '@zjarlin/layout'
import LoginPage from './LoginPage.vue'
import MobileLoginPage from './mobile/MobileLoginPage.vue'

defineProps<{ initialAccount?: { username: string; password: string } | null }>()

const isMobile = useIsMobile()
</script>

<template>
  <MobileLoginPage v-if="isMobile" :initial-account="initialAccount" />
  <LoginPage v-else :initial-account="initialAccount" />
</template>
