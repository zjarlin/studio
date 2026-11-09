<script setup lang="ts">
import { computed } from 'vue'
import { ElTag } from 'element-plus'
// 字典读模型走宿主端口：包内不 import 应用壳的 `@/utils/dict`。
import { getDictObj } from '@ui-kit/host'

const props = defineProps<{ type: string; value?: unknown }>()
const option = computed(() => getDictObj(props.type, props.value))

// 宿主字典项的 colorType 是开放字符串（不同后端枚举），Element Plus 只认固定几档；
// 与旧实现 `colorType || 'info'` 等价，其余值一律回落 info。
const tagType = computed<'primary' | 'success' | 'warning' | 'info' | 'danger'>(() => {
  const value = option.value?.colorType
  return value === 'primary' || value === 'success' || value === 'warning' || value === 'danger'
    ? value
    : 'info'
})
</script>

<template>
  <ElTag v-if="option" :type="tagType" :class="option.cssClass">
    {{ option.label }}
  </ElTag>
  <span v-else>{{ value ?? '-' }}</span>
</template>
