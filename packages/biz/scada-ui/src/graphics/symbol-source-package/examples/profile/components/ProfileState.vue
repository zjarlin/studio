<script setup lang="ts">
import AppIcon from './AppIcon.vue'

defineProps<{ mode: 'loading' | 'error' | 'empty'; message?: string }>()
const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <section
    class="profile-state"
    :class="`profile-state--${mode}`"
    :aria-busy="mode === 'loading'"
    :aria-label="mode === 'loading' ? '正在加载个人资料' : undefined"
  >
    <template v-if="mode === 'loading'">
      <div class="profile-skeleton">
        <div class="profile-skeleton__aside"><i /><i /><i /><i /></div>
        <div class="profile-skeleton__main"><i /><i /><i /><div><i /><i /></div></div>
      </div>
      <p>正在读取个人资料…</p>
    </template>
    <template v-else>
      <span class="profile-state__mark"><AppIcon :name="mode === 'error' ? 'warning' : 'info'" :size="24" /></span>
      <h2>{{ mode === 'error' ? '个人资料加载失败' : '暂无可编辑的个人资料' }}</h2>
      <p>{{ message || (mode === 'error' ? '请检查网络后重试。' : '服务端没有返回当前账号的资料。') }}</p>
      <button type="button" class="button button--primary" @click="emit('retry')">
        <AppIcon name="refresh" :size="14" />重新加载
      </button>
    </template>
  </section>
</template>
