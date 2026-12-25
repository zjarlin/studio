<script lang="ts" setup>
import { UiImageViewer } from '@zjarlin/ui-overlay'
import { computed, ref, type PropType } from 'vue'
import { propTypes } from '@zjarlin/ui-foundation/vue/propTypes'

defineOptions({ name: 'ImageViewer' })

// 显式 import 而不是靠全局注册：`app.use(ElementPlus)` 只注册常规组件，
// `UiImageViewer` 不在那份清单里（Element Plus 把它归为「需按需引入」）。
// 依赖全局名会让组件在宿主上渲染成一个未解析的 <elimageviewer> 空标签 —— 不报错，只是不出图。
const props = defineProps({
  urlList: {
    type: Array as PropType<string[]>,
    default: (): string[] => []
  },
  zIndex: propTypes.number.def(200),
  initialIndex: propTypes.number.def(0),
  infinite: propTypes.bool.def(true),
  hideOnClickModal: propTypes.bool.def(false),
  teleported: propTypes.bool.def(false),
  show: propTypes.bool.def(false)
})

const getBindValue = computed(() => {
  const propsData: Record<string, unknown> = { ...props }
  delete propsData.show
  return propsData
})

const show = ref(props.show)

const close = () => {
  show.value = false
}
</script>

<template>
  <UiImageViewer v-if="show" v-bind="getBindValue" @close="close" />
</template>
