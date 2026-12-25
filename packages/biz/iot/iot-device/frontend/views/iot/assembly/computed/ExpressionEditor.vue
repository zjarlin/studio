<!--
  表达式积木编辑器（递归）。

  为什么不是「一行公式文本」：表达式在库里存的是 JSON AST，让用户手打 JSON 不现实，
  而自己解析一段中缀文本等于在浏览器里再造第二套文法（服务端还有一套校验）。
  这里直接编辑 AST：每个节点一个下拉（测点 / 数字 / 四则 / 取负 / 函数 / 空值），
  子节点递归展开 —— 用户看到的形状与落库的形状、服务端求值的形状完全一致。

  深度上限按 16 层挡住：服务端允许 32 层，但现场没有正当公式需要更深，
  而无限「加子表达式」会把弹窗撑成一条竖线。
-->
<template>
    <div class="expr-node" :class="{ nested: depth > 0 }">
        <div class="expr-row">
            <UiSelect :model-value="node.op" size="small" class="op" @update:model-value="changeOp">
                <UiOption v-for="item in OPERATORS" :key="item.value" :label="item.label" :value="item.value" />
            </UiSelect>
            <UiSelect v-if="pointNode" :model-value="pointNode.key" filterable size="small" class="grow"
                placeholder="选择测点" @update:model-value="(key: string) => emitNode({ op: 'POINT', key })">
                <UiOption v-for="item in keys" :key="item.key" :label="`${item.title}（${item.key}）`"
                    :value="item.key" />
            </UiSelect>
            <UiInputNumber v-else-if="numberNode" :model-value="numberNode.value" :controls="false" size="small"
                class="grow"
                @update:model-value="(value: number | undefined) => emitNode({ op: 'NUMBER', value: Number(value ?? 0) })" />
            <span v-else-if="node.op === 'NULL'" class="hint">空值：条件不满足时不出数（不写 0）</span>
            <template v-else-if="callNode">
                <UiSelect :model-value="callNode.fn" size="small" class="op"
                    @update:model-value="(fn: ComputedFunction) => changeFunction(fn)">
                    <UiOption v-for="fn in FUNCTIONS" :key="fn" :label="fn" :value="fn" />
                </UiSelect>
                <span class="hint">{{ ARITY_TEXT[callNode.fn] }}</span>
            </template>
            <span v-else class="hint">{{ binaryHint }}</span>
            <UiButton v-if="depth > 0" link type="danger" size="small" @click="emit('remove')">移除</UiButton>
        </div>

        <template v-if="binaryNode">
            <ExpressionEditor :model-value="binaryNode.left" :keys="keys" :depth="depth + 1"
                @update:model-value="(left: ComputedExpression) => emitNode({ ...binaryNode, left } as ComputedExpression)"
                @remove="emitNode(binaryNode.right)" />
            <ExpressionEditor :model-value="binaryNode.right" :keys="keys" :depth="depth + 1"
                @update:model-value="(right: ComputedExpression) => emitNode({ ...binaryNode, right } as ComputedExpression)"
                @remove="emitNode(binaryNode.left)" />
        </template>

        <template v-else-if="negNode">
            <ExpressionEditor :model-value="negNode.value" :keys="keys" :depth="depth + 1"
                @update:model-value="(value: ComputedExpression) => emitNode({ op: 'NEG', value })"
                @remove="emitNode(seed())" />
        </template>

        <template v-else-if="callNode">
            <ExpressionEditor v-for="(argument, index) in callNode.args" :key="index" :model-value="argument"
                :keys="keys" :depth="depth + 1"
                @update:model-value="(value: ComputedExpression) => replaceArgument(index, value)"
                @remove="removeArgument(index)" />
            <UiButton v-if="callNode.args.length < MAX_ARGUMENTS" link type="primary" size="small"
                :disabled="depth >= MAX_DEPTH" @click="addArgument">+ 参数</UiButton>
        </template>
    </div>
</template>

<script setup lang="ts">
import { UiSelect, UiOption, UiInputNumber, UiButton } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import type { ComputedExpression, ComputedFunction } from '../../../../../shared/computed-point.ts'

const props = withDefaults(defineProps<{
    modelValue: ComputedExpression
    keys: readonly { key: string; title: string }[]
    depth?: number
}>(), { depth: 0 })
const emit = defineEmits<{
    'update:modelValue': [value: ComputedExpression]
    remove: []
}>()

/** 与服务端元数表同一口径；这里只用于显示提示与默认参数个数。 */
const MAX_ARGUMENTS = 8
const MAX_DEPTH = 16
const FUNCTIONS: readonly ComputedFunction[] = ['Abs', 'Sqrt', 'Min', 'Max', 'Round', 'If']
const OPERATORS = [
    { value: 'POINT', label: '测点' },
    { value: 'NUMBER', label: '数字' },
    { value: 'ADD', label: '加 +' },
    { value: 'SUB', label: '减 −' },
    { value: 'MUL', label: '乘 ×' },
    { value: 'DIV', label: '除 ÷' },
    { value: 'NEG', label: '取负' },
    { value: 'CALL', label: '函数' },
    { value: 'NULL', label: '空值' }
] as const
const ARITY_TEXT: Record<ComputedFunction, string> = {
    Abs: '1 个参数',
    Sqrt: '1 个参数',
    Min: '2 个及以上',
    Max: '2 个及以上',
    Round: '1～2 个（值，小数位）',
    If: '3 个（条件，成立值，不成立值）'
}

// 每个分支单独收窄：模板里的 `v-if` 只能窄化它自己那个表达式，
// 靠一个布尔 computed 无法让 `binaryNode.left` 通过类型检查。
const node = computed(() => props.modelValue)
const pointNode = computed(() => (props.modelValue.op === 'POINT' ? props.modelValue : null))
const numberNode = computed(() => (props.modelValue.op === 'NUMBER' ? props.modelValue : null))
const negNode = computed(() => (props.modelValue.op === 'NEG' ? props.modelValue : null))
const callNode = computed(() => (props.modelValue.op === 'CALL' ? props.modelValue : null))
const binaryNode = computed(() => {
    const value = props.modelValue
    return value.op === 'ADD' || value.op === 'SUB' || value.op === 'MUL' || value.op === 'DIV' ? value : null
})
// 两个子表达式是**上下**排列的（各占一行），不是左右 —— 提示词必须跟着真实排版说，
// 否则「左除右」会让人去找一个并不存在的左/右关系。
const binaryHint = computed(() => {
    switch (props.modelValue.op) {
        case 'ADD': return '上下两值相加'
        case 'SUB': return '上减下'
        case 'MUL': return '上下两值相乘'
        case 'DIV': return '上除下（上面 ÷ 下面）；除数为 0 时不出数'
        default: return ''
    }
})

function emitNode(value: ComputedExpression): void {
    emit('update:modelValue', value)
}

/** 新子节点的默认形状：优先用第一个可用测点，没有就退成常量 1。 */
function seed(): ComputedExpression {
    const first = props.keys[0]
    return first === undefined ? { op: 'NUMBER', value: 1 } : { op: 'POINT', key: first.key }
}

function changeOp(op: string): void {
    switch (op) {
        case 'POINT': {
            const first = props.keys[0]
            emitNode({ op: 'POINT', key: first?.key ?? '' })
            return
        }
        case 'NUMBER':
            emitNode({ op: 'NUMBER', value: 1 })
            return
        case 'NULL':
            emitNode({ op: 'NULL' })
            return
        case 'ADD':
        case 'SUB':
        case 'MUL':
        case 'DIV':
            emitNode({ op, left: seed(), right: seed() } as ComputedExpression)
            return
        case 'NEG':
            emitNode({ op: 'NEG', value: seed() })
            return
        case 'CALL':
            emitNode({ op: 'CALL', fn: 'Abs', args: [seed()] })
            return
        default:
            return
    }
}

function changeFunction(fn: ComputedFunction): void {
    const current = callNode.value
    if (current === null) return
    const want = fn === 'If' ? 3 : fn === 'Min' || fn === 'Max' ? 2 : 1
    const args = [...current.args]
    while (args.length > want) args.pop()
    while (args.length < want) args.push(seed())
    emitNode({ op: 'CALL', fn, args })
}

function replaceArgument(index: number, value: ComputedExpression): void {
    const current = callNode.value
    if (current === null) return
    emitNode({ op: 'CALL', fn: current.fn, args: current.args.map((item, at) => (at === index ? value : item)) })
}

function removeArgument(index: number): void {
    const current = callNode.value
    if (current === null || current.args.length <= 1) return
    emitNode({ op: 'CALL', fn: current.fn, args: current.args.filter((_, at) => at !== index) })
}

function addArgument(): void {
    const current = callNode.value
    if (current === null) return
    emitNode({ op: 'CALL', fn: current.fn, args: [...current.args, seed()] })
}
</script>

<style scoped>
.expr-node {
    display: grid;
    gap: 6px;
}

.expr-node.nested {
    padding-left: 12px;
    border-left: 2px dashed var(--el-border-color-lighter);
}

.expr-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.op {
    width: 120px;
    flex: 0 0 auto;
}

.grow {
    flex: 1 1 200px;
    min-width: 140px;
}

.hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
</style>
