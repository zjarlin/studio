<template>
  <main
    v-meta="{
      name: '移动端首页',
      parentName: '移动端',
    }"
    class="mobile-home"
  >
    <!-- <OkmNavBar title="移动工作台" /> -->
    <OkmNavBar2 title="移动工作台" />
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
import OkmNavBar from '@zjarlin/components/mobile-components/okm-nav-bar/index.vue'
import OkmNavBar2 from '@zjarlin/components/mobile-components/okm-nav-bar2/index.vue'

// 页面形状（挂哪个壳、要不要底栏、会不会被缓存）是组件自己的事：
// 写在 defineOptions 里，任何拿到组件的代码都读得到；`v-meta` 只留菜单树上的身份与位置。
defineOptions({ name: 'MobileHome', layout: 'mobile', mobileFooter: true, keepAlive: false })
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
