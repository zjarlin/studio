<template>
  <main
    v-meta="{
      parentName: '移动端',
      parent: '/m',
      name: '移动端首页',
      path: '/m/home',
      permission: 'scada:page:home_overview:view',
      hidden: true,
      keepAlive: false,
      mobileScreen: true
    }"
    class="mobile-home"
  >
    <component
      :is="VanNavBar"
      title="移动工作台"
      fixed
      placeholder
      safe-area-inset-top
    />
    <section class="mobile-home-content" aria-label="移动端首页内容">
      <PublishedPage code="home_overview" />
    </section>
  </main>
</template>

<script setup lang="ts">
import { resolveComponent } from 'vue'
import PublishedPage from '../../../published-pages/PublishedPage.vue'

const VanNavBar = resolveComponent('van-nav-bar')

defineOptions({ name: 'MobileHome', layout: 'mobile'  })
</script>

<style scoped>
.mobile-home {
  min-height: 100dvh;
  background: var(--el-bg-color-page);
}

.mobile-home-content {
  width: 100%;
  min-height: calc(100dvh - var(--van-nav-bar-height, 46px));
  overflow-x: hidden;
  background: var(--el-bg-color);
}
</style>
