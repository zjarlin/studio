<template>
  <div :class="getClass" :style="getWrapperStyle">
    <!--
      2.x 的入口元素仍然是 `<img>`（或 canvas），Cropper 构造时在它旁边插入
      `<cropper-canvas>` 这一整块 Web Components，并把这个 `<img>` 设为 `display:none`。
      所以这里保留 `<img>`，不能换成 `<div>`。
    -->
    <!--
      2.x 的裁剪层必须插在 `<img>` 的**同一个父节点**里：`Cropper` 构造时执行
      `container.insertBefore(fragment, element.nextSibling)`，container 只能是
      `element.parentElement` 或其祖先链上的同一个节点，否则 `insertBefore` 会抛
      NotFoundError（node 不是该节点的子节点）。所以舞台必须包住 `<img>`，不能做兄弟。
    -->
    <div ref="stageElRef" class="ui-cropper-image-stage">
      <img
        ref="imgElRef"
        :alt="alt"
        :crossorigin="crossorigin"
        :src="src"
        :style="getImageStyle"
      />
    </div>
  </div>
</template>
<script lang="ts" setup>
import { computed, onMounted, onUnmounted, ref, watch, type CSSProperties, type PropType } from 'vue'
import CropperJs from 'cropperjs'
import { useDebounceFn } from '@vueuse/core'
import { propTypes } from '@zjarlin/ui-foundation/vue/propTypes'
import type { CropendResult, CropInfo, Cropper, CropperOptions } from './types'

defineOptions({ name: 'Cropper' })

/**
 * 2.x 的模板：与上游 `DEFAULT_TEMPLATE` 同构，但把 `cropper-selection` 的
 * `initial-coverage` 做成可配置、并去掉了 2.x 默认带的十字准星（头像裁剪里是噪点）。
 *
 * 尺寸与图层都交给元素自己的 `:host` 样式；这里只补三条宿主侧约束：
 * - `height: 100%`：`<cropper-canvas>` 默认 `min-height: 100px`，撑不满容器时下方留白；
 * - `width: 100%`：模板默认按内容宽度，容器是 flex 时会挤成 200px；
 * - `display: block`：避免 inline 元素带来的基线间隙（截图里那条 4px 白边）。
 */
const TEMPLATE = `
  <cropper-canvas background style="width:100%;height:100%;display:block">
    <cropper-image rotatable scalable skewable translatable></cropper-image>
    <cropper-shade></cropper-shade>
    <cropper-handle action="select" plain></cropper-handle>
    <cropper-selection initial-coverage="__COVERAGE__" movable resizable>
      <cropper-grid role="grid" bordered covered></cropper-grid>
      <cropper-handle action="move" theme-color="rgba(255, 255, 255, 0.35)"></cropper-handle>
      <cropper-handle action="n-resize"></cropper-handle>
      <cropper-handle action="e-resize"></cropper-handle>
      <cropper-handle action="s-resize"></cropper-handle>
      <cropper-handle action="w-resize"></cropper-handle>
      <cropper-handle action="ne-resize"></cropper-handle>
      <cropper-handle action="nw-resize"></cropper-handle>
      <cropper-handle action="se-resize"></cropper-handle>
      <cropper-handle action="sw-resize"></cropper-handle>
    </cropper-selection>
  </cropper-canvas>
`

const props = defineProps({
  src: propTypes.string.def(''),
  alt: propTypes.string.def(''),
  circled: propTypes.bool.def(false),
  realTimePreview: propTypes.bool.def(true),
  height: propTypes.string.def('360px'),
  crossorigin: {
    type: String as PropType<'' | 'anonymous' | 'use-credentials' | undefined>,
    default: undefined
  },
  imageStyle: { type: Object as PropType<CSSProperties>, default: () => ({}) },
  options: { type: Object as PropType<CropperOptions>, default: () => ({}) }
})

const emit = defineEmits<{
  cropend: [payload: CropendResult]
  ready: [instance: Cropper]
  cropendError: []
}>()

const imgElRef = ref<HTMLImageElement>()
const stageElRef = ref<HTMLElement>()
/** 2.x 的 `Cropper` 实例本身只负责查找元素；工具栏操作都打到 `<cropper-image>` 上。 */
const handle = ref<Cropper | null>(null)
let cropper: CropperJs | null = null

// 组件内部类名与宿主设计系统解耦，ui-kit 可原样搬到其他应用。
const prefixCls = 'ui-cropper-image'
const debounceRealTimeCroppered = useDebounceFn(realTimeCroppered, 80)

const getImageStyle = computed((): CSSProperties => {
  return {
    height: props.height,
    maxWidth: '100%',
    ...props.imageStyle
  }
})

const getClass = computed(() => {
  return [prefixCls, { [`${prefixCls}--circled`]: props.circled }]
})

const getWrapperStyle = computed((): CSSProperties => {
  return { height: `${props.height}`.replace(/px/, '') + 'px' }
})

onMounted(init)
onUnmounted(destroy)

// `src` 变化时 2.x 不会自己换图：要改 `<cropper-image>` 的 `src` 并重新居中。
// 1.x 也是手动重建，这里保留「换图 = 重建裁剪层」的语义，避免把旧选中框留到新图上。
watch(
  () => props.src,
  async () => {
    destroy()
    await init()
  }
)

function resolveOptions() {
  return {
    aspectRatio: props.options.aspectRatio ?? 1,
    initialCoverage: props.options.initialCoverage ?? 0.8,
    movable: props.options.movable ?? true,
    zoomable: props.options.zoomable ?? true,
    rotatable: props.options.rotatable ?? true,
    scalable: props.options.scalable ?? true,
    resizable: props.options.resizable ?? true,
    background: props.options.background ?? true
  }
}

async function init() {
  const imgEl = imgElRef.value
  const stageEl = stageElRef.value
  if (!imgEl || !stageEl || !props.src) return

  const options = resolveOptions()
  cropper = new CropperJs(imgEl, {
    container: stageEl,
    template: TEMPLATE.replace('__COVERAGE__', String(options.initialCoverage))
  })

  const canvas = cropper.getCropperCanvas()
  const image = cropper.getCropperImage()
  const selection = cropper.getCropperSelection()
  if (!canvas || !image || !selection) return

  // 2.x 的布尔属性是「存在即真」，写 `"false"` 仍会被当成开（`attributeChangedCallback`
  // 只看 value 是否为 null）。所以关掉的项必须 `removeAttribute`，不能设字符串。
  toggleAttribute(image, 'rotatable', options.rotatable)
  toggleAttribute(image, 'scalable', options.scalable)
  toggleAttribute(image, 'translatable', options.movable)
  toggleAttribute(canvas, 'background', options.background)
  toggleAttribute(selection, 'movable', options.movable)
  toggleAttribute(selection, 'resizable', options.resizable)
  selection.setAttribute('aspect-ratio', String(options.aspectRatio))
  if (props.circled) {
    selection.setAttribute('border-radius', '50%')
    image.classList.add('ui-cropper-image--circled')
  }

  // 2.x 的 `change` 由 `<cropper-selection>` 派发（选中框移动/缩放），
  // 与 1.x 的 `crop` / `cropmove` 是同一类触发点。
  selection.addEventListener('change', onSelectionChange)
  canvas.addEventListener('wheel', onWheel, { passive: true })

  await image.$ready()
  selection.$center()
  handle.value = createHandle(image, selection, canvas)
  realTimeCroppered()
  emit('ready', handle.value)
}

/** 布尔属性：真则设空值，假则移除（见 `init()` 注释里 2.x 的语义）。 */
function toggleAttribute(element: Element, name: string, enabled: boolean) {
  if (enabled) element.setAttribute(name, '')
  else element.removeAttribute(name)
}

function destroy() {
  if (cropper) {
    // `destroy()` 只摘掉它自己插入的 `<cropper-canvas>`，并把 `<img>` 的 display 还原；
    // 舞台里那个 `<img>` 是 Vue 管的节点，**不能**在这里 `replaceChildren()`，
    // 否则换图重建时 `imgElRef` 指向一个已经脱离文档的节点。
    cropper.destroy()
    cropper = null
  }
  handle.value = null
}

function onSelectionChange() {
  if (!props.realTimePreview) return
  debounceRealTimeCroppered()
}

function onWheel() {
  if (!props.realTimePreview) return
  debounceRealTimeCroppered()
}

/**
 * 把 2.x 的元素 API 收成 1.x 时代的方法名。
 *
 * `CopperModal` 的工具栏按 `reset` / `rotate` / `scaleX` / `scaleY` / `zoom` 调用；
 * 换实现时不改调用方，也让将来的 3.x 只改这一处。
 */
function createHandle(
  image: NonNullable<ReturnType<CropperJs['getCropperImage']>>,
  selection: NonNullable<ReturnType<CropperJs['getCropperSelection']>>,
  canvas: NonNullable<ReturnType<CropperJs['getCropperCanvas']>>
): Cropper {
  return {
    reset() {
      // 1.x 的 `reset()` 是「回到挂载时的样子」：变换清零 + 图片重新按初始拟合铺满，
      // 只做 `$resetTransform()` 会把图片退回到 1:1 原始像素（64×64 的图缩在左上角）。
      image.$resetTransform()
      image.$center(image.initialFit)
      selection.$center()
    },
    rotate(angle: number) {
      // 2.x 的 `$rotate` 收弧度字符串或数字（角度），与 1.x 的 `rotate(deg)` 一致。
      image.$rotate(`${angle}deg`)
    },
    scaleX() {
      image.$scale(-1, 1)
    },
    scaleY() {
      image.$scale(1, -1)
    },
    zoom(scale: number) {
      // 1.x：`zoom(0.1)` 放大 10%，`zoom(-0.1)` 缩小 10%。2.x 的 `$zoom` 同语义。
      image.$zoom(scale)
    },
    getData(): CropInfo {
      return {
        x: selection.x,
        y: selection.y,
        width: selection.width,
        height: selection.height
      }
    },
    getCroppedCanvas(): Promise<HTMLCanvasElement> {
      return selection.$toCanvas({ width: selection.width, height: selection.height })
    }
  }
}

function realTimeCroppered() {
  if (props.realTimePreview) croppered()
}

async function croppered() {
  if (!handle.value) return
  const imgInfo = handle.value.getData()
  if (imgInfo.width <= 0 || imgInfo.height <= 0) return
  try {
    const canvas = await handle.value.getCroppedCanvas()
    const blob = await toBlob(canvas)
    if (!blob) return
    const imgBase64 = await blobToDataURL(blob)
    emit('cropend', { imgBase64, imgInfo })
  } catch {
    emit('cropendError')
  }
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
</script>
<style lang="scss">
$prefix-cls: ui-cropper-image;

.#{$prefix-cls} {
  position: relative;

  // `<img>` 只是 cropperjs 的取图源：2.x 构造时会把它的 `src` 抄给 `<cropper-image>`
  // 并把自身设为 `display:none`。这里用样式兜底，避免别的样式把它又显示出来。
  &-stage > img {
    display: none;
  }

  // `<img>` 被 cropper 设为 display:none，容器高度由外层 style 给；
  // 裁剪层绝对定位铺满，避免 Web Components 撑开容器导致布局跳动。
  &-stage {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }
}
</style>
