<!--
  产品分类 / 设备分类共用的一个筛选器。

  分类本身是树：摊平成「缩进标签」的普通下拉里，
  「远程IO / DI」和「DI」看着一样，选完也只回显末级名字，看不出筛的是哪一支。
  这里用级联选择器：逐级展开，选到任意一级，选完回显完整路径的面包屑（「远程IO / AO」），
  筛选条件与回显是同一条路径。

  只做筛选：值就是分类 id 字符串，不在这里提供分类维护入口。
-->
<template>
  <el-cascader
    ref="cascaderRef"
    :model-value="modelValue"
    :options="options"
    :props="cascaderProps"
    :show-all-levels="true"
    separator=" / "
    :popper-class="popperClass"
    clearable
    filterable
    :placeholder="placeholder"
    :aria-label="ariaLabel"
    class="assets-pane__filter"
    @update:model-value="onChange"
    @visible-change="onVisibleChange"
  />
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import type { CascaderProps } from 'element-plus'
import type { CategoryTreeOption } from '@iot/features/iot-assets/asset-tree.mjs'

defineOptions({ name: 'CategoryCascader' })

withDefaults(
  defineProps<{
    /** 选中的分类编号；空字符串表示「全部分类」。 */
    modelValue?: string
    options: CategoryTreeOption[]
    placeholder?: string
    ariaLabel?: string
  }>(),
  { modelValue: '', placeholder: '全部分类', ariaLabel: '按分类筛选' }
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const cascaderRef = ref<{
  togglePopperVisible?: (visible?: boolean) => void
}>()
const panelId = `category-cascader-${Math.random().toString(36).slice(2, 9)}`
const popperClass = computed(() => ['category-cascader-popper', panelId])

/**
 * `emitPath: false`：只取末级编号，筛选条件是一个分类 id，不是整条路径。
 * `checkStrictly: true`：任意一级都能选（父分类＝筛整支），
 * 不然父节点只是展开菜单、不能被选中，「筛整个远程IO」就做不到。
 */
const cascaderProps: CascaderProps = {
  value: 'value',
  label: 'label',
  children: 'children',
  emitPath: false,
  checkStrictly: true,
  expandTrigger: 'click'
}

/** 级联器清空时会回 `undefined`/数组，这里统一收敛成字符串，避免筛选条件变成 `undefined`。 */
function onChange(value: unknown) {
  emit('update:modelValue', typeof value === 'string' ? value : '')
}

/**
 * `checkStrictly` 下 Element Plus 只把节点前的单选圈当选中区，点整行标签只会展开菜单：
 * 鼠标必须精准落到 12px 的圆圈上，等于把「选分类」做成了一次瞄准练习。
 *
 * 统一成一句话：**点名字＝选这一级，点箭头＝展开下一级**。
 * 命中行尾展开箭头就交回官方逻辑，其余位置把点击转给行内单选圈完成选中；
 * 键盘（方向键 + Enter）仍走官方实现，转交失败时自然退回原行为。
 */
let panel: HTMLElement | null = null

function onVisibleChange(visible: boolean) {
  if (visible) {
    nextTick(() => bindPanel())
    return
  }
  unbindPanel()
}

function bindPanel() {
  unbindPanel()
  panel = document.querySelector<HTMLElement>(`.${popperClass.value[1]} .el-cascader-panel`)
  panel?.addEventListener('click', onPanelClick, true)
}

function unbindPanel() {
  panel?.removeEventListener('click', onPanelClick, true)
  panel = null
}

function onPanelClick(event: Event) {
  const target = event.target as HTMLElement | null
  const node = target?.closest('.el-cascader-node')
  if (!node) return
  // 单选圈自带选中逻辑；箭头负责展开下一级，两者都交回官方实现。
  if (target.closest('.el-radio, .el-checkbox, .el-cascader-node__postfix')) return
  const choice = node.querySelector<HTMLInputElement>('input[type="radio"]')
  if (!choice) return
  event.preventDefault()
  event.stopPropagation()
  choice.click()
  // 单选筛选选完就收起，避免用户以为还要再点一次确认。
  nextTick(() => cascaderRef.value?.togglePopperVisible?.(false))
}

onBeforeUnmount(unbindPanel)

defineExpose({ panelId })
</script>

<style scoped>
/*
 * 尺寸交给宿主栏（`assets-pane__filter`）：级联器只是那一行的第一件，
 * 和搜索框谁先让位由栏的布局决定，这里不写死第二份宽度。
 * 这里只补级联器自己的表现：选完的路径要能整段省略，不能把图标挤出去。
 */
:deep(.el-input__inner) {
  text-overflow: ellipsis;
}
</style>
