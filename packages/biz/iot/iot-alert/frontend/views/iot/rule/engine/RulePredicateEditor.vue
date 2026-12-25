<template>
  <div class="rule-condition-editor border border-solid border-line-lighter rounded-[6px] p-[16px]">
    <div class="rule-condition-editor__header flex items-center justify-between gap-[12px] mb-[14px]">
      <UiSelect :model-value="expression.type" aria-label="表达式类型" @change="changeType">
        <UiOption label="字段比较" value="CONDITION" />
        <UiOption label="条件组合" value="GROUP" />
      </UiSelect>
      <template v-if="expression.type === 'GROUP'">
        <UiSelect v-model="expression.groupOperator" aria-label="组合方式" @change="changeOperator">
          <UiOption label="全部满足（与）" value="AND" />
          <UiOption label="任一满足（或）" value="OR" />
          <UiOption label="不满足（非）" value="NOT" />
        </UiSelect>
        <UiButton :disabled="expression.groupOperator === 'NOT'" @click="addChild">添加条件</UiButton>
      </template>
    </div>
    <template v-if="expression.type === 'GROUP'">
      <div v-for="(_, index) in expression.children" :key="index" class="mb-8px">
        <RulePredicateEditor v-model="expression.children![index]" :facts="facts" />
        <UiButton text type="danger" :disabled="(expression.children?.length ?? 0) <= 1"
          @click="expression.children?.splice(index, 1)">删除此条件</UiButton>
      </div>
    </template>
    <div v-else class="rule-condition-row grid grid-cols-[minmax(260px,1.5fr)_minmax(130px,0.55fr)_minmax(220px,1fr)_36px] gap-[10px] items-center mb-[10px] max-bp-761:grid-cols-[minmax(0,1fr)]">
      <UiSelect v-model="expression.left" filterable placeholder="选择事实字段" aria-label="事实字段" @change="changeFact">
        <UiOption v-for="fact in facts" :key="fact.code" :value="fact.code" :label="factLabel(fact)" />
      </UiSelect>
      <UiSelect v-model="expression.operator" placeholder="操作符" aria-label="比较运算" @change="changeComparison">
        <UiOption v-for="operator in selectedFact?.operators ?? ['EQ']" :key="operator" :value="operator"
          :label="operatorLabels[operator]" />
      </UiSelect>
      <UiSelect v-if="!unary && enumOptions.length > 0" :model-value="enumSelection"
        :multiple="setOperator" :placeholder="setOperator ? '选择状态（可多选）' : '选择状态'"
        aria-label="比较值" @update:model-value="updateEnumValue">
        <UiOption v-for="option in enumOptions" :key="option.value" :label="option.label" :value="option.value" />
      </UiSelect>
      <UiInput v-else-if="!unary" :model-value="displayValue" :placeholder="setOperator ? '用逗号分隔多个值' : '比较值'"
        aria-label="比较值" @update:model-value="updateValue" />
    </div>
  </div>
</template>
<script setup lang="ts">
import { UiSelect, UiOption, UiButton, UiInput } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import type { RuleComparisonOperator, RuleExpressionDsl, RuleFactDefinition } from '../../../../../shared/index.ts'
import { factLabel } from './fact-visibility.ts'
const expression = defineModel<RuleExpressionDsl>({ required: true })
const props = defineProps<{ facts: RuleFactDefinition[] }>()
const selectedFact = computed(() => props.facts.find((fact) => fact.code === expression.value.left))
const unary = computed(() => ['IS_NULL', 'IS_NOT_NULL'].includes(expression.value.operator ?? ''))
const setOperator = computed(() => ['IN', 'NOT_IN'].includes(expression.value.operator ?? ''))
/** ENUM 事实只从目录声明的 enumValues 里选，显示中文标签、存英文码。 */
const ENUM_LABELS: Record<string, string> = {
  ONLINE: '在线',
  OFFLINE: '离线',
  HEARTBEAT_LOST: '心跳丢失',
  DATA_ABNORMAL: '数据异常',
}
const enumOptions = computed(() => selectedFact.value?.dataType === 'ENUM'
  ? (selectedFact.value?.enumValues ?? []).map((value) => ({ value, label: ENUM_LABELS[value] ?? value }))
  : [])
const enumSelection = computed(() => setOperator.value
  ? (expression.value.values ?? []).map(String)
  : (expression.value.right === undefined || expression.value.right === null ? '' : String(expression.value.right)))
const displayValue = computed(() => setOperator.value
  ? (expression.value.values ?? []).join(', ')
  : String(expression.value.right ?? ''))
const operatorLabels: Record<RuleComparisonOperator, string> = {
  EQ: '等于', NE: '不等于', GT: '大于', GE: '大于等于', LT: '小于', LE: '小于等于',
  IN: '属于集合', NOT_IN: '不属于集合', CONTAINS: '包含', NOT_CONTAINS: '不包含',
  IS_NULL: '为空', IS_NOT_NULL: '非空'
}
const leaf = (): RuleExpressionDsl => ({ type: 'CONDITION', left: '', operator: 'EQ', right: '' })
const changeType = (type: RuleExpressionDsl['type']) => {
  expression.value = type === 'GROUP' ? { type, groupOperator: 'AND', children: [leaf()] } : leaf()
}
const addChild = () => { (expression.value.children ??= []).push(leaf()) }
const changeOperator = () => {
  if (expression.value.groupOperator === 'NOT') {
    expression.value.children = [expression.value.children?.[0] ?? leaf()]
  }
}
const changeFact = () => {
  expression.value.operator = selectedFact.value?.operators[0] ?? 'EQ'
  expression.value.right = ''
  expression.value.values = []
}
const changeComparison = () => {
  delete expression.value.right
  expression.value.values = []
}
const parseValue = (value: string): unknown => {
  const text = value.trim()
  if (selectedFact.value?.dataType === 'NUMBER' && text !== '' && Number.isFinite(Number(text))) {
    return Number(text)
  }
  if (selectedFact.value?.dataType === 'BOOLEAN' && ['true', 'false'].includes(text)) {
    return text === 'true'
  }
  return text
}
const updateValue = (value: string) => {
  if (setOperator.value) {
    expression.value.values = value.split(',').map(parseValue)
  } else {
    expression.value.right = parseValue(value)
  }
}
const updateEnumValue = (value: string | string[]) => {
  if (setOperator.value) {
    expression.value.values = Array.isArray(value) ? value : [value]
    delete expression.value.right
  } else {
    expression.value.right = Array.isArray(value) ? value[0] : value
    expression.value.values = []
  }
}
</script>
