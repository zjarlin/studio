<script setup lang="ts">
import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AdminLayout from '@/layout/AdminLayout.vue'
import { hasSession, sessionRevision } from '@/utils/auth'

const route = useRoute()
const router = useRouter()
watch(sessionRevision, () => {
  if (!hasSession() && !route.meta.public) {
    void router.replace({ path: '/login', query: { redirect: route.fullPath } })
  }
})
</script>

<template>
  <RouterView v-if="route.meta.public" />
  <AdminLayout v-else-if="hasSession()" :key="sessionRevision" />
</template>
