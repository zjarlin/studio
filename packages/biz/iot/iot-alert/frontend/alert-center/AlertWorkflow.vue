<script setup lang="ts">
import { computed, type Component } from 'vue'
import { RouterLink, useRoute } from 'vue-router'

// 告警中心的流程壳：四个页面共享一条步骤条与上/下一步。
// 标题走 props 而不是写死，宿主只决定「这条流程叫什么」，包决定它包含哪几步。
defineOptions({ name: 'AlertWorkflow' })

const props = defineProps<{
  steps: { path: string; label: string; optional: boolean }[]
  screen: Component
  title: string
}>()
const route = useRoute()
// 只有步骤页会挂这个壳；找不到当前路径时回落第一步，避免显示「步骤 0 / 4」。
const matched = computed(() => props.steps.findIndex(step => step.path === route.path))
const active = computed(() => (matched.value < 0 ? 0 : matched.value))
</script>

<template>
  <section class="alarm-flow">
    <header><h1>{{ title }}</h1><span>步骤 {{ active + 1 }} / {{ steps.length }}</span></header>
    <nav :aria-label="`${title}流程`">
      <RouterLink v-for="(step, i) in steps" :key="step.path" :to="step.path" :aria-current="i === active ? 'step' : undefined">
        <b>{{ i + 1 }}</b><span>{{ step.label }}<small v-if="step.optional">可选</small></span>
      </RouterLink>
    </nav>
    <component :is="screen" :key="route.path" />
    <footer>
      <RouterLink v-if="active > 0" :to="steps[active - 1].path">上一步</RouterLink>
      <RouterLink v-if="active + 1 < steps.length" class="next" :to="steps[active + 1].path">下一步：{{ steps[active + 1].label }}</RouterLink>
    </footer>
  </section>
</template>

<style scoped>
.alarm-flow { color:var(--el-text-color-primary); min-width:0 }
header,footer { display:flex; align-items:center; gap:16px; padding:14px 0 }
h1 { margin:0; font-size:22px }
header>span,small { color:var(--el-text-color-secondary); font-size:12px }
nav { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(165px,100%),1fr)); margin:0 0 16px; background:var(--el-bg-color); border-bottom:1px solid var(--el-border-color) }
nav a { display:flex; align-items:center; gap:10px; padding:14px 10px; color:inherit; text-decoration:none; border-bottom:3px solid transparent }
nav b { display:grid; place-items:center; width:26px; height:26px; border-radius:50%; background:var(--el-fill-color) }
nav a[aria-current=step] { border-color:var(--el-color-primary); color:var(--el-color-primary) }
nav a[aria-current=step] b,.next { background:var(--el-color-primary); color:white }
small { margin-left:5px } footer { justify-content:flex-end } footer a { padding:8px 12px; border-radius:4px; text-decoration:none }
</style>
