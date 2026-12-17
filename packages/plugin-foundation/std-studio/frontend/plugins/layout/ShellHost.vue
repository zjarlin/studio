<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import MobileLayout from './MobileLayout.vue'
import AdminLayout from './AdminLayout.vue'

const route = useRoute()
const fullscreen = computed(() => route.meta.layout === 'fullscreen' || route.query.mode === 'run')
</script>

<template>
  <RouterView v-if="fullscreen" />
  <MobileLayout v-else-if="route.meta.layout === 'mobile'">
    <RouterView />
  </MobileLayout>
  <AdminLayout v-else />
</template>
