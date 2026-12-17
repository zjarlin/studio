<script setup lang="ts">
import { computed, type Component } from 'vue'
import { useRoute } from 'vue-router'
import { providePageAgent, type PageAgentService } from '@zjarlin/system-agent-ui/components/page-agent'
import { service } from './kernel/registry'
import type { Session } from './plugins/auth'
const { ready, component: Login } = service<Session>('std:auth')
const Shell = service<Component>('std:shell')
const pageAgent = service<PageAgentService>('std:page-agent')
// 插件 SDK 在 Cordis 根服务上登记，Vue 页面在同一作用域读取同一份注册表。
providePageAgent(pageAgent.registry)
const route = useRoute()
const standaloneLogin = computed(() => route.path === '/login')
</script>
<template>
  <RouterView v-if="ready && standaloneLogin" />
  <component v-else-if="ready" :is="Shell" />
  <component v-if="!ready" :is="Login" />
</template>
