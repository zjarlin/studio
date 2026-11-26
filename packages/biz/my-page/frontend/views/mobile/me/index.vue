<template>
  <MyPage
    v-meta="{
      name: '我的',
      path: '/m/me',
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
