<template>
          <div class="rule-grid rule-grid--2">
            <el-form-item label="条件类型">
              <el-radio-group v-model="condition.type" @change="handleTypeChange">
                <el-radio-button v-for="option in whenTypeOptions" :key="option.value" :value="option.value" :disabled="option.value === 'AGGREGATE' && !aggregateAvailable">
                  {{ option.label }}
                </el-radio-button>
              </el-radio-group>
            </el-form-item>
            <el-form-item label="事实来源">
              <el-select v-model="condition.source" class="w-full" >
                <el-option
                  v-for="source in availableSources"
                  :key="source.code"
                  :label="source.name"
                  :value="source.code"
                  :disabled="condition.type === 'AGGREGATE' && !source.aggregateAllowed"
                />
              </el-select>
            </el-form-item>
          </div>

          <div v-if="condition.type === 'AGGREGATE'" class="rule-grid rule-grid--2 mb-18px">
            <el-form-item label="时间窗口">
              <el-input v-model="condition.window!.duration" placeholder="ISO-8601，例如 PT2H">
                <template #prepend>时长</template>
              </el-input>
            </el-form-item>
            <el-form-item label="聚合阈值">
              <div class="flex items-center gap-8px">
                <el-select v-model="condition.having!.metric" class="!w-170px" @change="handleMetricChange">
                  <el-option label="命中比例" value="MATCH_RATIO" />
                  <el-option label="命中数量" value="MATCHED_COUNT" />
                  <el-option label="总数" value="TOTAL_COUNT" />
                  <el-option label="命中比例差值" value="DELTA_ABS" />
                  <el-option label="命中比例变化率" value="DELTA_RATIO" />
                </el-select>
                <el-select v-model="condition.having!.operator" class="!w-110px">
                  <el-option v-for="item in numericOperators" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
                <el-input-number v-model="condition.having!.value" :step="0.1" controls-position="right" />
              </div>
            </el-form-item>
          </div>

          <div v-if="baselineEnabled" class="rule-grid rule-grid--3 mb-18px">
            <el-form-item label="基线方式">
              <el-select v-model="condition.baseline!.kind" class="w-full">
                <el-option label="环比上一周期" value="PREVIOUS_PERIOD" />
                <el-option label="同比去年同期" value="SAME_PERIOD_LAST_YEAR" />
                <el-option label="固定历史区间" value="FIXED_PERIOD" />
              </el-select>
            </el-form-item>
            <el-form-item v-if="condition.baseline!.kind === 'FIXED_PERIOD'" label="区间位移">
              <el-input v-model="condition.baseline!.offset" placeholder="ISO-8601，例如 P30D" />
            </el-form-item>
            <el-form-item v-else label="基线说明">
              <div class="rule-muted">位移由引擎按基线方式推导，无需手工填写。</div>
            </el-form-item>
          </div>

          <RulePredicateEditor v-model="condition.predicate" :facts="availableFacts" />
</template>
<script setup lang="ts">
import { computed } from 'vue'
import type { RuleWhenDsl, RuleFactDefinition, RuleFactSourceDefinition } from '@iot/api/iot/rule/engine'
import RulePredicateEditor from './RulePredicateEditor.vue'
const condition = defineModel<RuleWhenDsl>({ required: true })
const props = defineProps<{ sources: RuleFactSourceDefinition[]; facts: RuleFactDefinition[]; rootFact: string }>()
const availableSources = computed(() => props.sources.filter((source) => source.rootFact === props.rootFact))
const aggregateAvailable = computed(() => availableSources.value.some((source) => source.aggregateAllowed))
const availableFacts = computed(() => {
  const source = availableSources.value.find((item) => item.code === condition.value.source)
  return props.facts.filter((fact) => fact.rootFact === source?.code || fact.rootFact === source?.itemFactType)
})
const baselineEnabled = computed(() => ['DELTA_ABS', 'DELTA_RATIO'].includes(condition.value.having?.metric ?? ''))
const whenTypeOptions = [{ label: '单事实条件', value: 'CONDITION' }, { label: '聚合事实', value: 'AGGREGATE' }]
const numericOperators = [
  { label: '大于等于', value: 'GE' }, { label: '大于', value: 'GT' },
  { label: '小于等于', value: 'LE' }, { label: '小于', value: 'LT' }, { label: '等于', value: 'EQ' }
]
const handleTypeChange = () => {
  if (condition.value.type === 'AGGREGATE') {
    condition.value.window = { type: 'TUMBLING', duration: 'PT2H' }
    condition.value.having = { metric: 'MATCH_RATIO', operator: 'GE', value: 0.5 }
    condition.value.source = availableSources.value.find((source) => source.aggregateAllowed)?.code ?? ''
  } else {
    delete condition.value.window
    delete condition.value.having
    condition.value.baseline = null
  }
}
const handleMetricChange = () => {
  condition.value.baseline = baselineEnabled.value
    ? { kind: 'PREVIOUS_PERIOD', aggregate: 'AVG' }
    : null
}
</script>
<style scoped src="./rule-form.css"></style>
