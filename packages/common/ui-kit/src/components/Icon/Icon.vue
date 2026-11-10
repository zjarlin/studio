<script setup lang="ts">
import { computed, nextTick, ref, unref, watch } from 'vue'
import { ElIcon } from 'element-plus'
import Iconify from '@purge-icons/generated'

// 与宿主同一套图标管线：`ep:xxx` / 任意 iconify 集合（radix-icons、mdi……）走 purge-icons，
// `svg-icon:xxx` 走本地 svg 雪碧图。包内页面因此不再需要宿主 `@/components/Icon` 的第二份实现。
defineOptions({ name: 'Icon' })

const props = withDefaults(
  defineProps<{
    icon?: string
    color?: string
    size?: number
    svgClass?: string
  }>(),
  { icon: '', color: undefined, size: 16, svgClass: '' }
)

const elRef = ref<HTMLElement | null>(null)

const isLocal = computed(() => props.icon?.startsWith('svg-icon:'))

const symbolId = computed(() => {
  return unref(isLocal) ? `#icon-${props.icon.split('svg-icon:')[1]}` : props.icon
})

const getIconifyStyle = computed(() => {
  const { color, size } = props
  return {
    fontSize: `${size}px`,
    height: '1em',
    color
  }
})

const getSvgClass = computed(() => `iconify ${props.svgClass}`)

const updateIcon = async (icon: string) => {
  if (unref(isLocal)) return

  const el = unref(elRef)
  if (!el) return

  await nextTick()

  if (!icon) return

  const svg = Iconify.renderSVG(icon, {})
  if (svg) {
    el.textContent = ''
    el.appendChild(svg)
  } else {
    const span = document.createElement('span')
    span.className = 'iconify'
    span.dataset.icon = icon
    el.textContent = ''
    el.appendChild(span)
  }
}

watch(
  () => props.icon,
  (icon: string) => {
    updateIcon(icon)
  }
)
</script>

<template>
  <ElIcon :color="color" :size="size">
    <svg v-if="isLocal" :class="getSvgClass">
      <use :xlink:href="symbolId" />
    </svg>

    <span v-else ref="elRef" :class="$attrs.class" :style="getIconifyStyle">
      <span :class="getSvgClass" :data-icon="symbolId"></span>
    </span>
  </ElIcon>
</template>
