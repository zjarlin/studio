<template>
          <div class="rule-grid rule-grid--2 grid gap-[16px] grid-cols-[repeat(2,minmax(0,1fr))] max-bp-761:grid-cols-[minmax(0,1fr)]">
            <UiFormItem label="条件类型">
              <UiRadioGroup :model-value="condition.type" @update:model-value="handleTypeChange">
                <UiRadioButton v-for="option in whenTypeOptions" :key="option.value" :value="option.value"
                  :disabled="option.value === 'AGGREGATE' && !aggregateAvailable">
                  {{ option.label }}
                </UiRadioButton>
              </UiRadioGroup>
              <div v-if="!aggregateAvailable" class="rule-muted text-muted text-[12px] leading-[20px]">当前根对象没有支持聚合的事实来源。</div>
            </UiFormItem>
            <UiFormItem label="事实来源">
              <UiSelect v-model="condition.source" class="w-full" >
                <UiOption
                  v-for="source in availableSources"
                  :key="source.code"
                  :label="source.name"
                  :value="source.code"
                  :disabled="condition.type === 'AGGREGATE' && !source.aggregateAllowed"
                />
              </UiSelect>
            </UiFormItem>
          </div>

          <div v-if="condition.type === 'AGGREGATE'" class="rule-grid rule-grid--2 mb-18px grid gap-[16px] grid-cols-[repeat(2,minmax(0,1fr))] max-bp-761:grid-cols-[minmax(0,1fr)]">
            <UiFormItem label="时间窗口">
              <UiInput v-model="condition.window!.duration" placeholder="ISO-8601，例如 PT2H">
                <template #prepend>时长</template>
              </UiInput>
            </UiFormItem>
            <UiFormItem label="聚合阈值">
              <div class="flex items-center gap-8px">
                <UiSelect v-model="condition.having!.metric" class="!w-170px" @change="handleMetricChange">
                  <UiOption label="命中比例" value="MATCH_RATIO" />
                  <UiOption label="命中数量" value="MATCHED_COUNT" />
                  <UiOption label="总数" value="TOTAL_COUNT" />
                  <UiOption label="命中比例差值" value="DELTA_ABS" />
                  <UiOption label="命中比例变化率" value="DELTA_RATIO" />
                </UiSelect>
                <UiSelect v-model="condition.having!.operator" class="!w-110px">
                  <UiOption v-for="item in numericOperators" :key="item.value" :label="item.label" :value="item.value" />
                </UiSelect>
                <UiInputNumber v-model="condition.having!.value" :step="0.1" controls-position="right" />
              </div>
            </UiFormItem>
          </div>

          <div v-if="baselineEnabled" class="rule-grid rule-grid--3 mb-18px grid gap-[16px] grid-cols-[repeat(3,minmax(0,1fr))] max-bp-1101:grid-cols-[repeat(2,minmax(0,1fr))] max-bp-761:grid-cols-[minmax(0,1fr)]">
            <UiFormItem label="基线方式">
              <UiSelect v-model="condition.baseline!.kind" class="w-full">
                <UiOption label="环比上一周期" value="PREVIOUS_PERIOD" />
                <UiOption label="同比去年同期" value="SAME_PERIOD_LAST_YEAR" />
                <UiOption label="固定历史区间" value="FIXED_PERIOD" />
              </UiSelect>
            </UiFormItem>
            <UiFormItem v-if="condition.baseline!.kind === 'FIXED_PERIOD'" label="区间位移">
              <UiInput v-model="condition.baseline!.offset" placeholder="ISO-8601，例如 P30D" />
            </UiFormItem>
            <UiFormItem v-else label="基线说明">
              <div class="rule-muted text-muted text-[12px] leading-[20px]">位移由引擎按基线方式推导，无需手工填写。</div>
            </UiFormItem>
          </div>

          <RulePredicateEditor v-model="condition.predicate" :facts="availableFacts" />
          <div v-if="targetFiltered" class="rule-muted text-muted text-[12px] leading-[20px]">触发条件下拉仅显示所选产品/设备挂载的属性。</div>
</template>
<script setup lang="ts">
import { UiFormItem, UiRadioGroup, UiRadioButton, UiSelect, UiOption, UiInput, UiInputNumber } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import type {
  RuleWhenDsl,
  RuleWhenType,
  RuleFactDefinition,
  RuleFactSourceDefinition,
  RuleCatalogTarget,
  RuleScopeTargetSelection
} from '../../../../../shared/index.ts'
import RulePredicateEditor from './RulePredicateEditor.vue'
import { visibleFacts } from './fact-visibility.ts'
const condition = defineModel<RuleWhenDsl>({ required: true })
const props = defineProps<{
  sources: RuleFactSourceDefinition[]
  facts: RuleFactDefinition[]
  rootFact: string
  catalogTargets?: RuleCatalogTarget[]
  selectedTargets?: RuleScopeTargetSelection | null
}>()
const availableSources = computed(() => props.sources.filter((source) => source.rootFact === props.rootFact))
const aggregateAvailable = computed(() => availableSources.value.some((source) => source.aggregateAllowed))

const selectedTargetIds = computed(() => [
  ...(props.selectedTargets?.productIds ?? []),
  ...(props.selectedTargets?.deviceIds ?? [])
])
const targetFiltered = computed(() => selectedTargetIds.value.length > 0)
// 可见性与标签口径收敛到 fact-visibility：未选作用对象时保留身份字段用于批量
// 筛选，选了对象后隐藏身份字段并按挂载属性收窄遥测；同名属性带 identifier 后缀。
const availableFacts = computed(() => visibleFacts({
  facts: props.facts,
  sources: props.sources,
  currentSource: condition.value.source,
  catalogTargets: props.catalogTargets ?? [],
  selectedTargets: props.selectedTargets ?? null,
}))
const baselineEnabled = computed(() => ['DELTA_ABS', 'DELTA_RATIO'].includes(condition.value.having?.metric ?? ''))
const whenTypeOptions = [{ label: '单事实条件', value: 'CONDITION' }, { label: '聚合事实', value: 'AGGREGATE' }]
const numericOperators = [
  { label: '大于等于', value: 'GE' }, { label: '大于', value: 'GT' },
  { label: '小于等于', value: 'LE' }, { label: '小于', value: 'LT' }, { label: '等于', value: 'EQ' }
]
// 用整对象替换而不是改动 defineModel 的嵌套字段：单选组的 update 事件同步触发，
// 切换后窗口/阈值必须在同一次赋值里备齐，否则模板访问 window!.duration 会直接渲染失败。
const handleTypeChange = (raw: string | number | boolean) => {
  const type: RuleWhenType = raw === 'AGGREGATE' || raw === 'CONDITION' ? raw : condition.value.type
  if (type === condition.value.type) return
  const next: RuleWhenDsl = { ...condition.value, type }
  if (type === 'AGGREGATE') {
    next.window = { type: 'TUMBLING', duration: 'PT2H' }
    next.having = { metric: 'MATCH_RATIO', operator: 'GE', value: 0.5 }
    next.source = availableSources.value.find((source) => source.aggregateAllowed)?.code
      ?? availableSources.value[0]?.code
      ?? condition.value.source
  } else {
    delete next.window
    delete next.having
    next.baseline = null
  }
  condition.value = next
}
const handleMetricChange = () => {
  condition.value.baseline = baselineEnabled.value
    ? { kind: 'PREVIOUS_PERIOD', aggregate: 'AVG' }
    : null
}
</script>
