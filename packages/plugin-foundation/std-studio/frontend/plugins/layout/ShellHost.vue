<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { findPageByPath, service, type Registry } from '../../kernel/registry'
import MobileLayout from './MobileLayout.vue'
import AdminLayout from './AdminLayout.vue'

const route = useRoute()
const registry = service<Registry>('std:layout')
const page = computed(() => findPageByPath(registry.pages, route.path))
const layout = computed(() => page.value?.layout ?? route.meta.layout)
const fullscreen = computed(() => layout.value === 'fullscreen' || route.query.mode === 'run')
</script>

<template>
  <RouterView v-if="fullscreen" />
  <MobileLayout v-else-if="layout === 'mobile'">
    <RouterView />
  </MobileLayout>
  <AdminLayout v-else />
</template>
