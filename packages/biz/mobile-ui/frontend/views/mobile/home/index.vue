<template>
  <main
    v-meta="{
      parentName: '移动端',
      parent: '/m',
      name: '移动端首页',
      path: '/m/home',
      hidden: true,
      keepAlive: false,
      mobileScreen: true,
      mobileFooter: true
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
// 页面已从 scada-runtime 迁到本包；PublishedPage 是 scada-runtime 的正式导出
// （package.json exports['./published']），跨包引用走包名而不是相对路径。
import PublishedPage from '@zjarlin/scada-runtime/published'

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
