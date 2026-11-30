<template>
  <MyPage
    v-meta="{
      name: '我的',
      path: '/m/me',
      parentName: '移动端',
      parent: '/m',
      hidden: true,
      mobileScreen: true,
      mobileFooter: true
    }"
  />
</template>

<script setup lang="ts">
import MyPage from '../../../mobile/MyPage.vue'

defineOptions({ name: 'MyPageMobile' })
</script>
