<script setup lang="ts">
import { computed, nextTick, onMounted, ref, unref, watch } from 'vue'
import { iconRenderer } from '@zjarlin/ui-ports/host'
import { resolveIcon, toIconKey } from './icons'
// 无头图标名：不依赖视觉库前缀的短名（`plus`、`arrow-down`）。短名先查本地图标源，
// 再交给宿主的 iconify 渲染端口（`ep:*` 等兼容全名原样走端口）；`svg-icon:xxx` 走本地
// svg 雪碧图。
//
// 这里**不能**直接 `import Iconify from '@purge-icons/generated'`：那个虚拟模块由宿主的
// `vite-plugin-purge-icons` 生成，没装该插件的宿主连类型都解析不到（本应用
// 前端构建 #57 的 TS2307 即由此而来）。渲染实现由宿主绑定到 `HOST_ICON_RENDERER`,
// 组件从唯一的 Inversify 容器取 —— 与字典、鉴权、验证码、视口同一套端口约定。
// 根节点继承 attrs：class / title / aria-* 才能落到 `.ui-icon` 上。之前只把 `$attrs.class`
// 转发到内层 `<span>`，`title`（上移/下移）与 `aria-label` 全丢，图标按钮成了无提示的空位。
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

const iconName = computed(() => toIconKey(props.icon || props.name || ''))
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
  // 本地图标走模板里的组件。这里绝不能先清空节点再返回：
  // `textContent = ''` 会把 Vue 已经挂上的 svg 抹掉，图标就空了。
  if (localIcon.value) return

  const el = unref(elRef)
  if (!el) return

  await nextTick()

  if (!icon) {
    el.textContent = ''
    return
  }

  const svg = renderSvg(icon)
  el.textContent = ''
  if (svg) {
    el.appendChild(svg)
    return
  }

  const span = document.createElement('span')
  span.className = 'iconify'
  span.dataset.icon = icon
  el.appendChild(span)
}

/** 宿主的 iconify 端口：短名按 `ep:` 集合取 SVG；端口没有该集合时返回空，交给本地组件。 */
const renderSvg = (name: string) =>
  iconRenderer()?.renderSVG(name, {}) ?? iconRenderer()?.renderSVG(`ep:${name}`, {})

const localIcon = computed(() => {
  if (unref(isLocal) || !unref(iconName)) return undefined
  const name = unref(iconName)
  if (renderSvg(name)) return undefined
  return resolveIcon(name)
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
  <span class="ui-icon" :style="{ color, fontSize: `${size}px`, height: '1em' }" v-bind="$attrs">
    <svg v-if="isLocal" :class="getSvgClass">
      <use :xlink:href="symbolId" />
    </svg>

    <span v-else ref="elRef" style="display: inline-flex; align-items: center; justify-content: center" :style="getIconifyStyle">
      <component :is="localIcon" v-if="localIcon" :class="getSvgClass" />
      <span v-else :class="getSvgClass" :data-icon="symbolId"></span>
    </span>
  </span>
</template>
