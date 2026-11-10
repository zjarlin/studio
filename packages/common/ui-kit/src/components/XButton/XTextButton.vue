<script setup lang="ts">
import { computed, useAttrs } from 'vue'
import type { PropType } from 'vue'
import { ElButton } from 'element-plus'
import { Icon } from '../Icon'

defineOptions({ name: 'XTextButton' })

const props = withDefaults(
  defineProps<{
    modelValue?: boolean
    loading?: boolean
    preIcon?: string
    postIcon?: string
    title?: string
    type?: '' | 'primary' | 'success' | 'warning' | 'danger' | 'info'
    circle?: boolean
    round?: boolean
    plain?: boolean
    onClick?: ((...args: any[]) => any) | null
  }>(),
  {
    modelValue: false,
    loading: false,
    preIcon: '',
    postIcon: '',
    title: '',
    type: 'primary',
    circle: false,
    round: false,
    plain: false,
    onClick: null
  }
)

const attrs = useAttrs()
const getBindValue = computed(() => {
  const delArr: string[] = ['title', 'preIcon', 'postIcon', 'onClick']
  const obj: Record<string, any> = { ...attrs, ...props }
  for (const key in obj) {
    if (delArr.indexOf(key) !== -1) {
      delete obj[key]
    }
  }
  return obj
})
</script>

<template>
  <ElButton link v-bind="getBindValue" @click="onClick">
    <Icon v-if="preIcon" :icon="preIcon" class="x-button__icon" />
    {{ title ? title : '' }}
    <Icon v-if="postIcon" :icon="postIcon" class="x-button__icon" />
  </ElButton>
</template>

<style lang="scss" scoped>
.x-button__icon {
  margin-right: 1px;
}

:deep(.el-button.is-text) {
  padding: 8px 4px;
  margin-left: 0;
}

:deep(.el-button.is-link) {
  padding: 8px 4px;
  margin-left: 0;
}
</style>
