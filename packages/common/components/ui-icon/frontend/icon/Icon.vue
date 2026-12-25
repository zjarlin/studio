<script setup lang="ts">
import { computed, nextTick, onMounted, ref, unref, watch } from 'vue'
import { iconRenderer } from '@zjarlin/ui-ports/host'
// 与宿主同一套图标管线：`ep:xxx` / 任意 iconify 集合（radix-icons、mdi……）走宿主的
// iconify 渲染端口，`svg-icon:xxx` 走本地 svg 雪碧图。包内页面因此不再需要宿主
// `@/components/icon` 的第二份实现。
//
// 这里**不能**直接 `import Iconify from '@purge-icons/generated'`：那个虚拟模块由宿主的
// `vite-plugin-purge-icons` 生成，没装该插件的宿主连类型都解析不到（本应用
// 前端构建 #57 的 TS2307 即由此而来）。渲染实现由宿主绑定到 `HOST_ICON_RENDERER`,
// 组件从唯一的 Inversify 容器取 —— 与字典、鉴权、验证码、视口同一套端口约定。
defineOptions({ name: 'Icon' })

const props = withDefaults(
  defineProps<{
    icon?: string
    /** 兼容以字符串声明图标的调用方；与 `icon` 等价，`icon` 优先。 */
    name?: string
    color?: string
    size?: number
    svgClass?: string
  }>(),
  { icon: '', name: '', color: undefined, size: 16, svgClass: '' }
)

const elRef = ref<HTMLElement | null>(null)

const iconName = computed(() => props.icon || props.name || '')
const isLocal = computed(() => iconName.value.startsWith('svg-icon:'))

const symbolId = computed(() => {
  return unref(isLocal) ? `#icon-${iconName.value.split('svg-icon:')[1]}` : iconName.value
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

  const svg = iconRenderer()?.renderSVG(icon, {})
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

onMounted(() => {
  void updateIcon(iconName.value)
})
watch(
  iconName,
  (icon: string) => {
    void updateIcon(icon)
  }
)
</script>

<template>
  <span class="ui-icon" :style="{ color, fontSize: `${size}px`, height: '1em' }">
    <svg v-if="isLocal" :class="getSvgClass">
      <use :xlink:href="symbolId" />
    </svg>

    <span v-else ref="elRef" :class="$attrs.class" :style="getIconifyStyle">
      <span :class="getSvgClass" :data-icon="symbolId"></span>
    </span>
  </span>
</template>
