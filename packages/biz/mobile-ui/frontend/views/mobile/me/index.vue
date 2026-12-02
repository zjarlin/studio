<template>
  <MyPage
    v-meta="{
      name: '我的',
      parentName: '移动端',
    }"
  />
</template>

<script setup lang="ts">
import MyPage from '../../../mobile/MyPage.vue'

defineOptions({ name: 'MyPageMobile', layout: 'mobile', mobileFooter: true })
</script>
