<script setup lang="ts">
import { computed, provide } from 'vue'
import { useRoute } from 'vue-router'
import AdminLayout from './AdminLayout.vue'
import MobileLayout from './mobile/MobileLayout.vue'
import { toMenuItems } from './menuItems.ts'
import { MENU_ITEMS } from './extensions.ts'
import { LAYOUT_SESSION, useLayoutSession } from './useShellLayout.ts'

const route = useRoute()
// 会话只建一次：`inject` 读不到本组件自己 `provide` 的东西（Vue 只沿父链解析），
// 所以这里必须用局部变量传给 `provide`，否则移动壳拿到的是第二套导航装配。
const session = useLayoutSession()
provide(LAYOUT_SESSION, session)

// 选壳有两个来源，优先级分明：
// 1. `route.meta.mobileScreen`（构建期从 `v-meta="{ mobileScreen: true }"` 采集，见 `ui/src/router.ts`）——
//    菜单页面的路由记录是运行期按数据库行动态挂载的，组件本身**没有**静态的 `layout` 选项，
//    所以源码里声明才是权威；
// 2. 组件的 `defineOptions({ layout: 'mobile' })` —— 给不进菜单的独立页面与测试用，
//    这些页面的路由是手写的，没有构建期声明。
// 已确认的路由记录含解析后的页面组件，不为读取布局选项二次调用懒加载器。
const isMobilePage = computed(() => {
  if (route.meta.mobileScreen === true) return true
  const page = route.matched.at(-1)?.components?.default
  return Boolean(page && 'layout' in page && page.layout === 'mobile')
})

// 菜单项只算一次，两个壳都读这一份：后台侧栏把它交给 ShellSidebar，
// 移动壳的导航条（若注册）inject 的也是它。移动端因此没有「自己的遍历」，
// 也就不可能出现「PC 显示了、手机上却不显示」的第二套显隐规则。
provide(MENU_ITEMS, computed(() => toMenuItems(session.navigation?.value ?? [])))
</script>

<template>
  <RouterView v-if="!route.matched.length || route.name === 'not-found' || route.name === 'app-entry'" />
  <MobileLayout v-else-if="isMobilePage" />
  <AdminLayout v-else />
</template>
