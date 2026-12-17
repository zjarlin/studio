<script setup lang="ts">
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
    <ElCard shadow="never" class="max-w-2xl">
      <template #header>
        <span class="text-base font-semibold">个人中心</span>
      </template>
      <ElDescriptions :column="1" border>
        <ElDescriptionsItem label="账号">{{ principal?.user ?? '-' }}</ElDescriptionsItem>
        <ElDescriptionsItem label="当前租户">{{ principal?.tenant ?? '-' }}</ElDescriptionsItem>
        <ElDescriptionsItem label="角色">{{ roleLabel }}</ElDescriptionsItem>
        <ElDescriptionsItem label="登录状态">
          {{ principal?.anonymous === true ? '未登录（免登录访问）' : '已登录' }}
        </ElDescriptionsItem>
      </ElDescriptions>
    </ElCard>
  </div>
</template>
