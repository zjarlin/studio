<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Picture } from '@element-plus/icons-vue'

defineOptions({ name: 'BrandIcon' })

/**
 * 品牌图：按候选顺序逐个尝试，全部失败时显示占位图标而不是破图。
 *
 * 与数据源无关（只要一组 URL），所以放在通用层：应用图标、租户图标、组织标识
 * 都能直接用。业务侧的「用户偏好 > 构建默认」这类回退**顺序**由调用方决定，
 * 组件只负责按序容错。
 */
const props = withDefaults(
  defineProps<{
    /** 候选图片地址，按优先级排列；重复地址会自动去重。 */
    sources: readonly string[]
    alt?: string
  }>(),
  { alt: '' }
)

const attempt = ref(0)
const list = computed(() => [...new Set(props.sources.filter(Boolean))])
const source = computed(() => list.value[attempt.value])

// 候选集合变化（例如用户换了图标）时从第一张重新开始。
watch(list, () => {
  attempt.value = 0
})
</script>

<template>
  <img v-if="source" :src="source" :alt="alt" @error="attempt += 1" />
  <ElIcon v-else :aria-label="alt || undefined" :aria-hidden="!alt"><Picture /></ElIcon>
</template>
