<script setup lang="ts">
import { ElInput } from 'element-plus'
import { ref, watch } from 'vue'

/**
 * 组态面板里的文本输入。
 *
 * Element Plus 的 `el-input` 是**受控**组件：只传 `model-value`、不回写 `update:model-value`
 * 时，它会在每个 `nextTick` 把原生 input 的值重置回 props，于是「敲一个字就消失」。
 * 原生 input 没有这个约束，所以从原生控件迁过来时必须补一层草稿态。
 *
 * 默认保留原来「失焦/回车才提交」的语义（`change`），而不是逐字写回文档：
 * 事件绑定与属性面板的写入都会进撤销栈，逐字提交会把历史刷成一片。
 * 名称这类需要即时预览的字段用 `immediate` 逐字提交，由宿主用合并键把撤销压成一步。
 * 提交失败时父组件可以选择不回写，草稿留在输入框里（例如 JSON 还没解析成功）。
 *
 * 尺寸默认走组件库的 `small`（24px）。面板里所有 el-select / el-button 都是 `size="small"`，
 * 输入框若留在默认尺寸（32px），同一个动作行里就会出现两种高度——下拉 24px、旁边的输入框
 * 32px、「删除动作」24px。看上去不像一套控件，和「是不是没用组件库」是同一个观感问题。
 * 需要大号输入的地方显式传 `size`，不要在面板里另写一套高度。
 */
const props = withDefaults(
    defineProps<{
        modelValue?: string
        placeholder?: string
        disabled?: boolean
        /** 无障碍名称。Element Plus 会把 `aria-label` 落到内部原生元素上。 */
        ariaLabel?: string
        type?: 'text' | 'number' | 'textarea'
        rows?: number
        maxlength?: number
        /** 数值输入的范围与步长：落到内部原生 input 上，键盘上下键与浏览器校验都认。 */
        min?: number | string
        max?: number | string
        step?: number | string
        readonly?: boolean
        invalid?: boolean
        /** 逐字提交（每次输入就发 `change`），用于需要即时反映到画布的字段。 */
        immediate?: boolean
        /** 获得焦点时全选内容，便于整段替换。 */
        selectOnFocus?: boolean
        /** 组件库尺寸；面板默认 `small`，与同一行里的 el-select / el-button 对齐。 */
        size?: 'small' | 'default' | 'large'
    }>(),
    {
        modelValue: '',
        type: 'text',
        rows: 3,
        disabled: false,
        readonly: false,
        immediate: false,
        selectOnFocus: false,
        size: 'small'
    }
)
const emit = defineEmits<{ change: [value: string] }>()

const draft = ref(props.modelValue ?? '')
const input = ref<InstanceType<typeof ElInput>>()
// 只在外部真的换了值时才覆盖草稿：同样的值回来（提交后父组件回填）不该打断光标。
watch(
    () => props.modelValue,
    (value) => {
        if ((value ?? '') !== draft.value) draft.value = value ?? ''
    }
)

function update(value: string) {
    draft.value = value
    if (props.immediate) emit('change', value)
}

function commit(value: string | undefined) {
    if (props.immediate) return
    emit('change', value ?? '')
}

function focus() {
    if (props.selectOnFocus) input.value?.select()
}
</script>

<template>
    <ElInput ref="input" :model-value="draft" :type="type === 'textarea' ? 'textarea' : type" :size="size"
        :rows="type === 'textarea' ? rows : undefined" :placeholder="placeholder" :disabled="disabled"
        :readonly="readonly" :maxlength="maxlength" :min="min" :max="max" :step="step" :aria-label="ariaLabel"
        :aria-invalid="invalid || undefined" @update:model-value="update" @change="commit" @focus="focus" />
</template>
