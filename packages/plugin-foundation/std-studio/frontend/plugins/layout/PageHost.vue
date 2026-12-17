<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { findPageByPath, service, type Registry } from '../../kernel/registry'
import Contribution from './Contribution.vue'
const route = useRoute()
const registry = service<Registry>('std:layout')
const page = computed(() => findPageByPath(registry.pages, route.path))
</script>
<template>
  <section v-if="page" :key="page.id" :id="page.id ? 'page' : 'market'">
    <Contribution :entry="page" />
  </section>
  <ElEmpty v-else-if="!registry.pages.size" description="暂无可用页面" />
  <ElEmpty v-else description="页面未注册或插件已停用"><RouterLink to="/">返回首页</RouterLink></ElEmpty>
</template>
