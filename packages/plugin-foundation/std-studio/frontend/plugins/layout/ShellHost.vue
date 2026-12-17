<script setup lang="ts">
import { useRoute } from 'vue-router'
import { MobileLayout } from '@zjarlin/layout'
import AdminLayout from './AdminLayout.vue'

const route = useRoute()
</script>

<template>
  <MobileLayout v-if="route.meta.layout === 'mobile'">
    <RouterView />
  </MobileLayout>
  <AdminLayout v-else />
</template>
