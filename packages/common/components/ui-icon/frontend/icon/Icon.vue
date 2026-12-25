<script setup lang="ts">
import { computed, nextTick, onMounted, ref, unref, watch } from 'vue'
import { iconRenderer } from '@zjarlin/ui-ports/host'
import { resolveIcon } from './icons'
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

  if (!icon) {
    el.textContent = ''
    return
  }

  // 优先宿主绑定的 iconify 渲染端口；未绑定或集合里没有该图标时，`ep:*` 回落到
  // `resolveIcon` 的本地 Element Plus 图标组件，保证 `ep:*` 永远画得出来。
  const svg = iconRenderer()?.renderSVG(icon, {})
  el.textContent = ''
  if (svg) {
    el.appendChild(svg)
    return
  }

  if (localIcon.value && typeof localIcon.value === 'object') {
    // 本地图标是组件（不是 DOM 节点）：命令式路径不处理，交给模板里的动态组件。
    return
  }

  const span = document.createElement('span')
  span.className = 'iconify'
  span.dataset.icon = icon
  el.appendChild(span)
}

const localIcon = computed(() => {
  if (unref(isLocal) || !unref(iconName)) return undefined
  if (iconRenderer()?.renderSVG(unref(iconName), {})) return undefined
  return unref(iconName).startsWith('ep:') ? resolveIcon(unref(iconName)) : undefined
})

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
      <component :is="localIcon" v-if="localIcon" :class="getSvgClass" />
      <span v-else :class="getSvgClass" :data-icon="symbolId"></span>
    </span>
  </span>
</template>
