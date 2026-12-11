<script setup lang="ts">
import { computed, useAttrs } from 'vue'
import type { PropType } from 'vue'
import { ElButton } from 'element-plus'
import { Icon } from '@zjarlin/ui-icon/icon'

defineOptions({ name: 'XButton' })

const props = withDefaults(
  defineProps<{
    modelValue?: boolean
    loading?: boolean
    preIcon?: string
    postIcon?: string
    title?: string
    type?: '' | 'primary' | 'success' | 'warning' | 'danger' | 'info'
    link?: boolean
    circle?: boolean
    round?: boolean
    plain?: boolean
    /**
     * 点击回调。
     *
     * 不要写成 `| null`：模板里 `@click="onClick"` 要的是 `((evt: MouseEvent) => any) | undefined`，
     * 而 `null` 不在其中（TS2322）。默认值用 `undefined` —— 「没有回调」本来就是「缺席」，
     * 而不是一个显式的空值。
     */
    onClick?: (...args: any[]) => any
  }>(),
  {
    modelValue: false,
    loading: false,
    preIcon: '',
    postIcon: '',
    title: '',
    type: '',
    link: false,
    circle: false,
    round: false,
    plain: false,
    onClick: undefined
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
  <ElButton v-bind="getBindValue" @click="onClick">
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
