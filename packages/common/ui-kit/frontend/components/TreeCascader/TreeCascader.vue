<!--
  树形下拉（级联选择器）的通用封装。

  分类本身是树：摊平成「缩进标签」的普通下拉里，「远程IO / DI」和「DI」看着一样，
  选完也只回显末级名字，看不出筛的是哪一支。这里用级联选择器：逐级展开，
  选到任意一级，选完回显完整路径的面包屑（「远程IO / AO」）。

  组件只认「有 value / label / children 的树」，不认任何业务字段：
  数据源与筛选语义都留给调用方，common 层不出现业务名。
-->
<template>
  <!--
    外层包一层是有原因的：ElCascader 只透传 `class`，`data-*` 与 `aria-label` 会被丢掉
    （它内部把手写 attrs 只并进了 wrapper 的 class）。调用方要挂测试钩子、要写无障碍名字，
    都得落在一个稳定元素上 —— 所以由本组件给出这个元素，调用方的 class/属性落在这一层。
  -->
  <span ref="rootRef" class="tree-cascader" :class="{ 'is-disabled': disabled }">
    <ElCascader
      ref="cascaderRef"
      :model-value="modelValue"
      :options="cascaderOptions"
      :props="cascaderProps"
      :show-all-levels="true"
      :separator="separator"
      :popper-class="popperClass"
      clearable
      filterable
      :placeholder="placeholder"
      :disabled="disabled"
      @update:model-value="onChange"
      @visible-change="onVisibleChange"
    />
  </span>
</template>

<script lang="ts">
/** 级联选项：编号统一按字符串给出，只有存在子节点时才带 `children`。 */
export interface TreeCascaderOption {
  value: string
  label: string
  children?: TreeCascaderOption[]
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElCascader } from 'element-plus'
import type { CascaderOption, CascaderProps } from 'element-plus'

defineOptions({ name: 'TreeCascader' })

const props = withDefaults(
  defineProps<{
    /** 选中的节点编号；空字符串表示「不限」。 */
    modelValue?: string
    options: TreeCascaderOption[]
    placeholder?: string
    ariaLabel?: string
    /** 路径分隔符：默认「 / 」，与筛选回显一致。 */
    separator?: string
    disabled?: boolean
  }>(),
  {
    modelValue: '',
    placeholder: '全部',
    ariaLabel: '',
    separator: ' / ',
    disabled: false
  }
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

/**
 * 无障碍名字只能落在真正可聚焦的 `input` 上：`ElCascader` 不透传 `aria-label`，
 * 自己拼一个带 `role` 的外壳只会让读屏读到「组」而输入框仍然无名。
 * 这里等它渲染完再把名字写到内部输入框，标签变化也跟着改。
 */
const rootRef = ref<HTMLElement>()
function syncAriaLabel() {
  const input = rootRef.value?.querySelector('input')
  if (!input) return
  if (props.ariaLabel) input.setAttribute('aria-label', props.ariaLabel)
  else input.removeAttribute('aria-label')
}
watch(() => props.ariaLabel, () => nextTick(syncAriaLabel), { immediate: true, flush: 'post' })
onMounted(() => nextTick(syncAriaLabel))


/**
 * Element Plus 的 `CascaderOption` 是「带三个可选字段的宽松字典」，我们的公共类型是
 * 「value/label 必填的窄结构」——两者结构兼容但名义上不互相赋值（差一个索引签名）。
 * 转换只在这一处发生：调用方继续用强类型选项，不必给自己的业务类型加索引签名。
 */
const cascaderOptions = computed(() => props.options as unknown as CascaderOption[])

const cascaderRef = ref<{
  togglePopperVisible?: (visible?: boolean) => void
}>()
// 弹层挂在 body 上，样式类要唯一：同一页面可能出现多个级联器。
const panelId = `tree-cascader-${Math.random().toString(36).slice(2, 9)}`
const popperClass = computed(() => ['tree-cascader-popper', panelId])

/**
 * `emitPath: false`：只取末级编号，筛选条件是一个节点 id，不是整条路径。
 * `checkStrictly: true`：任意一级都能选（父节点＝筛整支），
 * 不然父节点只是展开菜单、不能被选中，「筛整个分支」就做不到。
 */
const cascaderProps: CascaderProps = {
  value: 'value',
  label: 'label',
  children: 'children',
  emitPath: false,
  checkStrictly: true,
  expandTrigger: 'click'
}

/** 清空时 Element Plus 会回 `undefined`/数组，这里统一收敛成字符串，避免条件变成 `undefined`。 */
function onChange(value: unknown) {
  emit('update:modelValue', typeof value === 'string' ? value : '')
}

/**
 * `checkStrictly` 下 Element Plus 只把节点前的单选圈当选中区，点整行标签只会展开菜单：
 * 鼠标必须精准落到 12px 的圆圈上，等于把「选一项」做成了一次瞄准练习。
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
  // 事件目标可能是文本节点/文档本身：没有元素就没有可转交的点击，直接放回官方逻辑。
  if (!target) return
  const node = target.closest('.el-cascader-node')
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
</script>

<style scoped>
/* 根就是「这一件」：占满宿主给的一档宽度，内部级联器跟着铺满。 */
.tree-cascader {
  display: inline-block;
  width: 100%;
}
.tree-cascader > .el-cascader {
  width: 100%;
}
/*
 * 宽度交给宿主栏：级联器只是那一行的其中一件，和旁边谁先让位由栏的布局决定，
 * 这里不写死第二份宽度。只补级联器自己的表现：选完的路径要能整段省略，不能把图标挤出去。
 */
:deep(.el-input__inner) {
  text-overflow: ellipsis;
}
</style>
