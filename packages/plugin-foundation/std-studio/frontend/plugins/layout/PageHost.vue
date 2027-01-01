<script setup lang="ts">
import { UiEmpty } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { findPageByPath, service, type Registry } from '../../kernel/registry'
import type { ViewsService } from '../views'
import Contribution from './Contribution.vue'
const route = useRoute()
const registry = service<Registry>('std:layout')
const views = service<ViewsService>('std:views')
const page = computed(() => findPageByPath(registry.pages, route.path))
/** 同一路径重新注册（源码调试热更新）时递增的版本：组件据此重挂，而不是复用旧实例。 */
const revision = computed(() => (page.value ? registry.revisions.get(page.value.id) ?? 0 : 0))
const allowed = computed(() => {
  const permitted = views.permissions.value
  if (permitted === null || permitted === undefined) return true
  return !!page.value && permitted.includes(page.value.id)
})
</script>
<template>
  <section v-if="page && allowed" :key="`${page.id}\u0000${revision}`" :id="page.id ? 'page' : 'market'">
    <Contribution :entry="page" />
  </section>
  <UiEmpty v-else-if="page" description="当前角色没有该视图的权限"><RouterLink to="/">返回首页</RouterLink></UiEmpty>
  <UiEmpty v-else-if="!registry.pages.size" description="暂无可用页面" />
  <UiEmpty v-else description="页面未注册或插件已停用"><RouterLink to="/">返回首页</RouterLink></UiEmpty>
</template>
