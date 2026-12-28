<script setup lang="ts">
/**
 * BUI 下拉菜单。
 *
 * 菜单必须 Teleport 到 body 并用 position: fixed 定位：宿主卡片（ContentCard）与滚动容器
 * 都带 `overflow: hidden/auto`，留在原地会被裁掉，出现「更多操作」只露出半截的问题。
 * 定位按触发元素视口坐标算，滚出视口或窗口缩放时自动收起。
 */
import { nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  trigger?: string
  disabled?: boolean
  splitButton?: boolean
  type?: string
  maxHeight?: string | number
}>(), { trigger: 'hover', disabled: false, splitButton: false })
const emit = defineEmits<{ command: [command: unknown]; visibleChange: [visible: boolean] }>()

const open = ref(false)
const root = ref<HTMLElement>()
const menu = ref<HTMLElement>()
const menuStyle = ref<Record<string, string>>({})

provide('bui-dropdown', {
  run(command: unknown) {
    open.value = false
    emit('command', command)
    emit('visibleChange', false)
  },
})

function toggle() {
  if (props.disabled) return
  open.value = !open.value
  emit('visibleChange', open.value)
}

function close() {
  if (!open.value) return
  open.value = false
  emit('visibleChange', false)
}

function position() {
  const rect = root.value?.getBoundingClientRect()
  if (!rect) return
  const gap = 4
  const menuRect = menu.value?.getBoundingClientRect()
  // 菜单按内容自适应宽度（width: max-content），用实测宽度做右边界夹取，不能假设等于触发器宽度。
  const width = menuRect?.width ?? 0
  const viewportHeight = window.innerHeight
  const viewportWidth = window.innerWidth
  const belowSpace = Math.max(0, viewportHeight - rect.bottom - gap - 4)
  const aboveSpace = Math.max(0, rect.top - gap - 4)
  const height = menuRect?.height ?? 0
  const below = belowSpace >= height || belowSpace >= aboveSpace
  const availableHeight = Math.max(80, below ? belowSpace : aboveSpace)
  const preferredMax = typeof props.maxHeight === 'number'
    ? props.maxHeight
    : Number.parseFloat(String(props.maxHeight ?? '')) || Number.POSITIVE_INFINITY
  const maxHeight = Math.min(preferredMax, availableHeight)
  const top = below ? rect.bottom + gap : Math.max(4, rect.top - gap - Math.min(height || maxHeight, maxHeight))
  const left = Math.max(4, Math.min(rect.left, viewportWidth - width - 4))
  menuStyle.value = {
    position: 'fixed',
    top: `${Math.max(4, top)}px`,
    left: `${left}px`,
    right: 'auto',
    bottom: 'auto',
    maxHeight: `${maxHeight}px`,
  }
}

watch(open, async (value) => {
  if (!value) return
  position()
  await nextTick()
  position()
})

function onPointer(event: PointerEvent) {
  // 拖拽（draggable 菜单项拖到画布）时 pointerdown 落在菜单项上，不在菜单内松手；
  // 此时不收起菜单，否则拖拽源被卸载、drop 收不到数据。
  if (event.target instanceof Node) {
    const draggable = event.target instanceof Element ? event.target.closest('[draggable="true"]') : null
    if (draggable) return
  }
  const target = event.target as Node
  if (root.value?.contains(target) || menu.value?.contains(target)) return
  close()
}

function onScroll(event: Event) {
  // 菜单内部滚动不关闭；外部容器滚动时菜单已脱离触发点，直接收起。
  if (menu.value?.contains(event.target as Node)) return
  close()
}

function onResize() {
  if (open.value) position()
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointer)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointer)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div ref="root" :class="['bui-dropdown', { 'is-disabled': disabled }]"
    @mouseenter="trigger === 'hover' && !disabled && (open = true)" @mouseleave="trigger === 'hover' && (open = false)">
    <span role="button" tabindex="0" :aria-expanded="open" aria-haspopup="menu"
      @click="trigger === 'click' && toggle()" @keydown.enter.prevent="trigger === 'click' && toggle()"
      @keydown.space.prevent="trigger === 'click' && toggle()" @keydown.esc="close"><slot /></span>
    <Teleport to="body">
      <div v-if="open" ref="menu" class="bui-dropdown__menu" :style="{
        ...menuStyle,
        overflowY: 'auto',
      }" role="menu">
        <slot name="dropdown" />
      </div>
    </Teleport>
  </div>
</template>
