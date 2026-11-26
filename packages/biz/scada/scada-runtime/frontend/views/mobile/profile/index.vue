<template>
  <main
    v-meta="{
      parentName: '移动端',
      parent: '/m',
      name: '我的',
      path: '/m/profile',
      permission: 'scada:page:profile:view',
      hidden: true,
      keepAlive: false,
      mobileScreen: true
    }"
  >
    <!-- <PublishedPage code="profile" /> -->
     <div>123</div>
  </main>
</template>

<script setup lang="ts">
import PublishedPage from '../../../published-pages/PublishedPage.vue'

defineOptions({ name: 'MobileProfile', layout: 'mobile' })
</script>
