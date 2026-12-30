<script setup lang="ts">
import { computed, nextTick, onMounted, ref, unref, watch } from 'vue'
import { iconRenderer } from '@zjarlin/ui-ports/host'
import { hasLocalIcon, resolveIcon, toIconKey } from './icons'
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
    size?: number | string
    svgClass?: string
  }>(),
  { icon: '', name: '', color: undefined, size: 16, svgClass: '' }
)

const elRef = ref<HTMLElement | null>(null)

const iconName = computed(() => toIconKey(props.icon || props.name || ''))
const isLocal = computed(() => iconName.value.startsWith('svg-icon:'))

// 根节点尺寸由组件样式 `.ui-icon` 兜底（见文件尾部 `<style>`）；这里只声明类名，不依赖
// 调用方通过 `$attrs.style` 传进来的内联样式。
const rootClass = ['ui-icon', props.svgClass].filter(Boolean) as string[]
// 根节点的视觉样式放进响应式 style 对象：`UiIcon` 通过 `useAttrs()` 透传的 style 在重渲染后
// 会变成 undefined，Vue 的 mergeProps 会因此丢掉模板内联 style 里的 width/height/flex，
// `.ui-icon` 的 1em 方框就没了。class 兜底见 `<style>`，这里再给内联一份。
const rootStyle = computed(() => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flex: 'none',
  width: '1em',
  height: '1em',
  color: props.color,
  fontSize: `${props.size}px`,
}))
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

  // 本地图标表命中的短名不经过宿主 iconify 端口：端口可能给出一个没有几何的空 `<svg>`
  // （0×N 的空壳），会把本地 `@element-plus/icons-vue` 组件抢走。
  const svg = hasLocalIcon(icon) ? undefined : renderSvg(icon)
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

/**
 * 宿主的 iconify 端口：短名按 `ep:` 集合取 SVG；端口没有该集合时返回空，交给本地组件。
 * 本地图标表已经命中的短名不走端口——端口若返回一个空 `<svg>`，图标组件就被抢走渲染，
 * 本地 `@element-plus/icons-vue` 永远不会被挂上，界面上只剩 0×N 的空壳。
 */
const renderSvg = (name: string) =>
  iconRenderer()?.renderSVG(name, {}) ?? iconRenderer()?.renderSVG(`ep:${name}`, {})

const localIcon = computed(() => {
  if (unref(isLocal) || !unref(iconName)) return undefined
  const name = unref(iconName)
  if (!hasLocalIcon(name) && renderSvg(name)) return undefined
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
  <span :class="rootClass" :style="rootStyle" v-bind="$attrs">
    <svg v-if="isLocal" :class="getSvgClass" style="width: 1em; height: 1em">
      <use :xlink:href="symbolId" />
    </svg>

    <span v-else ref="elRef" class="ui-icon__slot" style="display: inline-flex; align-items: center; justify-content: center; flex: none; width: 100%; height: 100%" :style="getIconifyStyle">
      <component :is="localIcon" v-if="localIcon" :class="getSvgClass" />
      <span v-else :class="getSvgClass" :data-icon="symbolId"></span>
    </span>
  </span>
</template>

<style>
/* 此处不能用 `<style scoped>`：`Icon` 在 BUI / Element Plus 皮肤里都会再包一层适配器，
   scoped 的 `data-v-*` 属性在 `UiIcon` 的 `useAttrs()` 重渲染后可能丢失，规则就整条失效。
   `.ui-icon` 是公共类名，这个单类规则保证任何皮肤、任何调用方下图标都是 1em 方框。 */
.ui-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 1em;
  height: 1em;
  line-height: 1;
}

/* 图标槽：`UiIcon` 经 `useAttrs()` 透传的 `style` 重渲染后会变成 undefined，Vue 的
   `mergeProps` 会把模板内联 style 一并抹掉（内层 span 变成 block、宽 0、svg 塌成 0×0）。
   尺寸/居中写在类里，不依赖内联样式也不依赖 scoped 属性。 */
.ui-icon__slot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 100%;
  height: 100%;
}

.ui-icon__slot > .iconify {
  width: 1em;
  height: 1em;
  flex: none;
}
</style>
