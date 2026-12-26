<script setup lang="ts">
import { UiCard, UiDescriptions, UiDescriptionsItem } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { service } from '../../kernel/registry'
import type { Session } from './index'

const auth = service<Session>('std:auth')
const principal = computed(() => auth.principal.value)
const roleLabel = computed(() => {
  switch (principal.value?.role) {
    case 'admin':
      return '管理员'
    case 'operator':
      return '操作员'
    case 'viewer':
      return '只读用户'
    default:
      return '-'
  }
})
</script>

<template>
  <div class="p-6">
    <UiCard shadow="never" class="max-w-2xl">
      <template #header>
        <span class="text-base font-semibold">个人中心</span>
      </template>
      <UiDescriptions :column="1" border>
        <UiDescriptionsItem label="账号">{{ principal?.user ?? '-' }}</UiDescriptionsItem>
        <UiDescriptionsItem label="当前租户">{{ principal?.tenant ?? '-' }}</UiDescriptionsItem>
        <UiDescriptionsItem label="角色">{{ roleLabel }}</UiDescriptionsItem>
        <UiDescriptionsItem label="登录状态">
          {{ principal?.anonymous === true ? '未登录（免登录访问）' : '已登录' }}
        </UiDescriptionsItem>
      </UiDescriptions>
    </UiCard>
  </div>
</template>
