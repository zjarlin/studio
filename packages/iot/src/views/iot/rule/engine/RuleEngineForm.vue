<template>
  <Drawer v-model="visible" :title="title" size="82%">
    <div v-loading="loading" class="rule-workbench">
      <div class="rule-workbench__steps">
        <el-steps :active="activeStep" finish-status="success" simple>
          <el-step title="基础信息" />
          <el-step title="触发条件" />
          <el-step title="执行动作" />
          <el-step title="校验模拟" />
        </el-steps>
      </div>

      <el-form ref="formRef" :model="formData" label-position="top" class="rule-form">
        <template v-if="activeStep === 0">
          <div class="rule-grid rule-grid--2">
            <el-form-item label="规则编码" prop="ruleCode" :rules="[{ required: true, message: '请输入规则编码' }]">
              <el-input
                v-model="formData.ruleCode"
                :disabled="formType === 'update'"
                maxlength="64"
                placeholder="例如 low_voltage_idle"
              />
            </el-form-item>
            <el-form-item label="规则名称" prop="name" :rules="[{ required: true, message: '请输入规则名称' }]">
              <el-input v-model="formData.name" maxlength="80" placeholder="请输入规则名称" />
            </el-form-item>
          </div>
          <el-form-item label="规则说明">
            <el-input v-model="formData.description" type="textarea" :rows="3" maxlength="500" show-word-limit />
          </el-form-item>
          <div class="rule-grid rule-grid--3">
            <el-form-item label="根业务对象">
              <el-select v-model="formData.scope.rootFact" class="w-full" @change="handleRootFactChange">
                <el-option
                  v-for="source in scopeSources"
                  :key="source.code"
                  :label="source.name"
                  :value="source.code"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="触发模式">
              <el-select v-model="formData.triggerModes" multiple collapse-tags class="w-full">
                <el-option label="周期复判" value="SCHEDULE" />
                <el-option label="事件触发" value="EVENT" />
                <el-option label="手动模拟" value="MANUAL" />
                <el-option label="历史回放" value="BACKFILL" />
              </el-select>
            </el-form-item>
            <el-form-item label="DSL 版本">
              <el-input :model-value="catalog?.dslVersion" disabled />
            </el-form-item>
          </div>
        </template>

        <template v-else-if="activeStep === 1">
          <div class="rule-grid rule-grid--2">
            <el-form-item label="条件类型">
              <el-radio-group v-model="formData.when.type">
                <el-radio-button v-for="option in whenTypeOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </el-radio-button>
              </el-radio-group>
            </el-form-item>
            <el-form-item label="事实来源">
              <el-select v-model="formData.when.source" class="w-full" @change="handleSourceChange">
                <el-option
                  v-for="source in availableSources"
                  :key="source.code"
                  :label="source.name"
                  :value="source.code"
                  :disabled="formData.when.type === 'AGGREGATE' && !source.aggregateAllowed"
                />
              </el-select>
            </el-form-item>
          </div>

          <div v-if="formData.when.type === 'AGGREGATE'" class="rule-grid rule-grid--2 mb-18px">
            <el-form-item label="时间窗口">
              <el-input v-model="formData.when.window!.duration" placeholder="ISO-8601，例如 PT2H">
                <template #prepend>时长</template>
              </el-input>
            </el-form-item>
            <el-form-item label="聚合阈值">
              <div class="flex items-center gap-8px">
                <el-select v-model="formData.when.having!.metric" class="!w-170px" @change="handleMetricChange">
                  <el-option label="命中比例" value="MATCH_RATIO" />
                  <el-option label="命中数量" value="MATCHED_COUNT" />
                  <el-option label="总数" value="TOTAL_COUNT" />
                  <el-option label="差值" value="DELTA_ABS" />
                  <el-option label="变化率" value="DELTA_RATIO" />
                </el-select>
                <el-select v-model="formData.when.having!.operator" class="!w-110px">
                  <el-option v-for="item in numericOperators" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
                <el-input-number v-model="formData.when.having!.value" :step="0.1" controls-position="right" />
              </div>
            </el-form-item>
          </div>

          <div v-if="baselineEnabled" class="rule-grid rule-grid--3 mb-18px">
            <el-form-item label="基线方式">
              <el-select v-model="formData.when.baseline!.kind" class="w-full">
                <el-option label="环比上一周期" value="PREVIOUS_PERIOD" />
                <el-option label="同比去年同期" value="SAME_PERIOD_LAST_YEAR" />
                <el-option label="固定历史区间" value="FIXED_PERIOD" />
              </el-select>
            </el-form-item>
            <el-form-item label="基线聚合">
              <el-select v-model="formData.when.baseline!.aggregate" class="w-full">
                <el-option label="平均值" value="AVG" />
                <el-option label="合计" value="SUM" />
                <el-option label="最大值" value="MAX" />
                <el-option label="最小值" value="MIN" />
                <el-option label="末值" value="LAST" />
              </el-select>
            </el-form-item>
            <el-form-item v-if="formData.when.baseline!.kind === 'FIXED_PERIOD'" label="区间位移">
              <el-input v-model="formData.when.baseline!.offset" placeholder="ISO-8601，例如 P1M" />
            </el-form-item>
            <el-form-item v-else label="基线说明">
              <div class="rule-muted">位移由引擎按基线方式推导，无需手工填写。</div>
            </el-form-item>
          </div>

          <div class="rule-condition-editor">
            <div class="rule-condition-editor__header">
              <div>
                <div class="font-600">事实条件</div>
                <div class="rule-muted">条件只引用已发布事实，不配置表名、字段名或 Join。</div>
              </div>
              <el-button type="primary" plain @click="addCondition">
                <Icon icon="ep:plus" class="mr-4px" />添加条件
              </el-button>
            </div>

            <div v-for="(condition, index) in directConditions" :key="condition.key" class="rule-condition-row">
              <el-select v-model="condition.left" filterable placeholder="选择事实字段" class="rule-condition-row__fact">
                <el-option-group v-for="group in factGroups" :key="group.label" :label="group.label">
                  <el-option
                    v-for="fact in group.facts"
                    :key="fact.code"
                    :label="factLabel(fact)"
                    :value="fact.code"
                  />
                </el-option-group>
              </el-select>
              <el-select v-model="condition.operator" placeholder="操作符" class="rule-condition-row__operator">
                <el-option
                  v-for="operator in operatorOptions(condition.left)"
                  :key="operator"
                  :label="operatorLabel(operator)"
                  :value="operator"
                />
              </el-select>
              <el-input
                v-if="!isUnaryOperator(condition.operator)"
                v-model="condition.right"
                :placeholder="rightPlaceholder(condition.left)"
                class="rule-condition-row__value"
              />
              <el-select v-else disabled class="rule-condition-row__value" placeholder="无需比较值" />
              <el-button
                text
                type="danger"
                :disabled="directConditions.length <= 1"
                @click="removeCondition(index)"
              >
                <Icon icon="ep:delete" />
              </el-button>
            </div>

            <div class="rule-condition-editor__joiner">
              <span>条件组合</span>
              <el-radio-group v-model="expressionOperator">
                <el-radio-button value="AND">全部满足</el-radio-button>
                <el-radio-button value="OR">任一满足</el-radio-button>
              </el-radio-group>
            </div>
          </div>
        </template>

        <template v-else-if="activeStep === 2">
          <div class="rule-action-list">
            <div v-for="(action, index) in formData.then" :key="action.id" class="rule-action-card">
              <div class="rule-action-card__header">
                <div>
                  <span class="font-600">{{ actionDefinition(action.action)?.name ?? action.action }}</span>
                  <el-tag v-if="actionDefinition(action.action)?.highRisk" type="danger" size="small" class="ml-8px">
                    高风险
                  </el-tag>
                </div>
                <el-button text type="danger" :disabled="formData.then.length <= 1" @click="removeAction(index)">
                  <Icon icon="ep:delete" />
                </el-button>
              </div>
              <div class="rule-grid rule-grid--3">
                <el-form-item label="动作 ID">
                  <el-input v-model="action.id" placeholder="例如 idle_alarm" />
                </el-form-item>
                <el-form-item label="动作类型">
                  <el-select v-model="action.action" class="w-full">
                    <el-option
                      v-for="definition in catalog?.actions ?? []"
                      :key="definition.type"
                      :label="definition.name"
                      :value="definition.type"
                    />
                  </el-select>
                </el-form-item>
                <el-form-item label="依赖动作">
                  <el-select v-model="action.dependsOn" clearable class="w-full">
                    <el-option
                      v-for="candidate in formData.then.slice(0, index)"
                      :key="candidate.id"
                      :label="candidate.id"
                      :value="candidate.id"
                    />
                  </el-select>
                </el-form-item>
              </div>
              <el-form-item label="消息模板">
                <el-input
                  v-model="action.params.messageTemplate"
                  type="textarea"
                  :rows="2"
                  placeholder="支持 ${matchedCount}、${totalCount}、${windowHours}"
                />
              </el-form-item>
              <template v-if="actionDefinition(action.action)?.supportsRepeat">
                <el-divider content-position="left">重复提醒</el-divider>
                <div class="rule-grid rule-grid--4">
                  <el-form-item label="次数上限">
                    <el-input-number
                      v-model="action.repeat!.total"
                      :min="1"
                      :max="100"
                      controls-position="right"
                      placeholder="不限"
                    />
                  </el-form-item>
                  <el-form-item label="关闭后间隔">
                    <el-input v-model="action.repeat!.delay" placeholder="PT5M" />
                  </el-form-item>
                  <el-form-item label="计数范围">
                    <el-select v-model="action.repeat!.counterScope" class="w-full">
                      <el-option label="按接收人" value="RECIPIENT" />
                      <el-option label="按终端" value="TERMINAL" />
                      <el-option label="按页面" value="PAGE" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="停止条件">
                    <el-select v-model="action.repeat!.stopOn" multiple collapse-tags class="w-full">
                      <el-option label="条件恢复" value="RECOVERED" />
                      <el-option label="已处理" value="PROCESSED" />
                      <el-option label="规则停用" value="RULE_DISABLED" />
                      <el-option label="对象删除" value="OBJECT_DELETED" />
                    </el-select>
                  </el-form-item>
                </div>
              </template>
            </div>
          </div>
          <el-button plain type="primary" @click="addAction">
            <Icon icon="ep:plus" class="mr-4px" />添加动作
          </el-button>
        </template>

        <template v-else>
          <div class="rule-simulation-bar">
            <el-date-picker
              v-model="simulationRange"
              type="datetimerange"
              value-format="YYYY-MM-DDTHH:mm:ssZ"
              range-separator="至"
              start-placeholder="开始时间"
              end-placeholder="结束时间"
            />
            <el-button :loading="validating" type="primary" plain @click="handleValidate">
              <Icon icon="ep:circle-check" class="mr-4px" />校验 DSL
            </el-button>
            <el-button :loading="simulating" type="primary" @click="handleSimulate">
              <Icon icon="ep:video-play" class="mr-4px" />历史模拟
            </el-button>
          </div>

          <el-alert
            v-if="validation"
            :type="validation.valid ? 'success' : 'error'"
            :closable="false"
            show-icon
            class="mb-16px"
          >
            <template #title>{{ validation.valid ? 'DSL 校验通过' : 'DSL 校验失败' }}</template>
            <template #default>
              <div v-if="validation.queryPlan" class="rule-plan-summary">
                预计扫描 {{ validation.queryPlan.estimatedObjects }} 个对象，时序点
                {{ validation.queryPlan.estimatedTelemetryPoints }} 个，成本 {{ validation.queryPlan.estimatedCost }}
              </div>
              <div v-for="issue in validation.issues" :key="issue.code + issue.path" class="mt-4px">
                {{ issue.path ? `${issue.path}: ` : '' }}{{ issue.message }}
              </div>
            </template>
          </el-alert>

          <el-card v-if="simulation" shadow="never" class="rule-simulation-card">
            <div class="rule-grid rule-grid--4">
              <div><div class="rule-muted">评估对象</div><div class="rule-metric">{{ simulation.evaluatedObjects }}</div></div>
              <div><div class="rule-muted">命中对象</div><div class="rule-metric">{{ simulation.matchedObjects }}</div></div>
              <div><div class="rule-muted">时序读取</div><div class="rule-metric">{{ simulation.estimatedTelemetryPoints }}</div></div>
              <div><div class="rule-muted">耗时</div><div class="rule-metric">{{ simulation.durationMillis }} ms</div></div>
            </div>
            <el-table :data="simulation.evidence" max-height="360" class="mt-16px">
              <el-table-column prop="rootObjectName" label="业务对象" min-width="180" />
              <el-table-column label="结果" width="90">
                <template #default="{ row }">
                  <el-tag :type="row.matched ? 'success' : 'info'">{{ row.matched ? '命中' : '未命中' }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="reason" label="判断依据" min-width="280" />
            </el-table>
          </el-card>
        </template>
      </el-form>
    </div>

    <template #footer>
      <div class="rule-footer">
        <el-button @click="visible = false">取消</el-button>
        <div>
          <el-button v-if="activeStep > 0" @click="activeStep--">上一步</el-button>
          <el-button v-if="activeStep < 3" type="primary" @click="handleNext">下一步</el-button>
          <el-button v-else type="primary" :loading="saving" @click="handleSave">
            {{ formType === 'create' ? '保存草稿' : '保存修改' }}
          </el-button>
        </div>
      </div>
    </template>
  </Drawer>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  RuleEngineApi,
  type RuleActionDsl,
  type RuleComparisonOperator,
  type RuleCompileResult,
  type RuleDraft,
  type RuleDsl,
  type RuleExpressionDsl,
  type RuleFactCatalog,
  type RuleFactDefinition,
  type RuleFactSourceDefinition,
  type RuleSimulation
} from '@iot/api/iot/rule/engine'

defineOptions({ name: 'RuleEngineForm' })

const emit = defineEmits<{ success: [] }>()
const message = useMessage()
const visible = ref(false)
const loading = ref(false)
const saving = ref(false)
const validating = ref(false)
const simulating = ref(false)
const formType = ref<'create' | 'update'>('create')
const activeStep = ref(0)
const formRef = ref()
const catalog = ref<RuleFactCatalog>()
const currentId = ref<string>()
const currentVersion = ref(0)
const validation = ref<RuleCompileResult>()
const simulation = ref<RuleSimulation>()
const simulationRange = ref<[string, string]>(defaultSimulationRange())
const expressionOperator = ref<'AND' | 'OR'>('AND')
const formData = reactive<RuleDsl>(defaultRule())
const conditionKeys = ref<string[]>([])

const baselineEnabled = computed(() => {
  const metric = formData.when.having?.metric
  return metric === 'DELTA_ABS' || metric === 'DELTA_RATIO'
})

const handleMetricChange = (metric: string) => {
  if (metric === 'DELTA_ABS' || metric === 'DELTA_RATIO') {
    formData.when.baseline = formData.when.baseline ?? {
      kind: 'PREVIOUS_PERIOD',
      aggregate: 'AVG'
    }
    return
  }
  formData.when.baseline = null
}

const title = computed(() => (formType.value === 'create' ? '新增通用规则' : '编辑通用规则'))
const scopeSources = computed(() => catalog.value?.sources ?? [])
const availableSources = computed(() => {
  const source = catalog.value?.sources ?? []
  return source.filter((item) => formData.scope.rootFact === item.rootFact)
})
const numericOperators = [
  { label: '大于等于', value: 'GE' },
  { label: '大于', value: 'GT' },
  { label: '小于等于', value: 'LE' },
  { label: '小于', value: 'LT' },
  { label: '等于', value: 'EQ' }
]
const whenTypeOptions = [
  { label: '单事实条件', value: 'CONDITION' },
  { label: '聚合事实', value: 'AGGREGATE' }
]
const directConditions = computed(() =>
  (formData.when.predicate.children ?? []).map((condition, index) => ({
    key: conditionKeys.value[index] ?? String(index),
    left: condition.left ?? '',
    operator: condition.operator ?? 'EQ',
    right: String(condition.right ?? '')
  }))
)
const factGroups = computed(() => {
  const groups = new Map<string, RuleFactDefinition[]>()
  ;(catalog.value?.facts ?? []).forEach((fact) => {
    const list = groups.get(fact.rootFact) ?? []
    list.push(fact)
    groups.set(fact.rootFact, list)
  })
  return [...groups.entries()].map(([label, facts]) => ({ label, facts }))
})

const open = async (type: 'create' | 'update', id?: string) => {
  visible.value = true
  loading.value = true
  formType.value = type
  currentId.value = id
  activeStep.value = 0
  validation.value = undefined
  simulation.value = undefined
  catalog.value = await RuleEngineApi.catalog()
  if (type === 'update' && id) {
    const detail = await RuleEngineApi.get(id)
    Object.assign(formData, detail.dsl)
    currentVersion.value = detail.version
    validation.value = detail.validation
    expressionOperator.value = detail.dsl.when.predicate.groupOperator === 'OR' ? 'OR' : 'AND'
  } else {
    Object.assign(formData, defaultRule())
    currentVersion.value = 0
    expressionOperator.value = 'AND'
  }
  syncConditionKeys()
  loading.value = false
}

const handleRootFactChange = () => {
  const source = availableSources.value.find((item) => item.aggregateAllowed) ?? availableSources.value[0]
  if (source) formData.when.source = source.code
}

const handleSourceChange = () => {
  if (!formData.when.window) formData.when.window = { type: 'CONTINUOUS', duration: 'PT2H' }
}

const addCondition = () => {
  formData.when.predicate.children ??= []
  formData.when.predicate.children.push({ type: 'CONDITION', left: '', operator: 'EQ', right: '', values: [] })
  conditionKeys.value.push(nextConditionKey())
}

const removeCondition = (index: number) => {
  formData.when.predicate.children?.splice(index, 1)
  conditionKeys.value.splice(index, 1)
}

const addAction = () => {
  formData.then.push(defaultAction(`action_${formData.then.length + 1}`))
}

const removeAction = (index: number) => formData.then.splice(index, 1)

const actionDefinition = (type: string) => catalog.value?.actions.find((item) => item.type === type)

const factLabel = (fact: RuleFactDefinition) => `${fact.name} · ${fact.code}${fact.unit ? ` (${fact.unit})` : ''}`

const operatorOptions = (factCode: string) =>
  catalog.value?.facts.find((item) => item.code === factCode)?.operators ?? ['EQ']

const operatorLabel = (operator: string) =>
  ({
    EQ: '等于', NE: '不等于', GT: '大于', GE: '大于等于', LT: '小于', LE: '小于等于',
    IN: '属于集合', NOT_IN: '不属于集合', CONTAINS: '包含', NOT_CONTAINS: '不包含',
    IS_NULL: '为空', IS_NOT_NULL: '非空'
  })[operator] ?? operator

const isUnaryOperator = (operator: RuleComparisonOperator) => operator === 'IS_NULL' || operator === 'IS_NOT_NULL'

const rightPlaceholder = (factCode: string) => {
  const fact = catalog.value?.facts.find((item) => item.code === factCode)
  if (!fact) return '请输入比较值'
  if (fact.enumValues.length) return `可选：${fact.enumValues.join('、')}`
  if (fact.dataType === 'NUMBER') return `请输入数字${fact.unit ? `，单位 ${fact.unit}` : ''}`
  if (fact.dataType === 'BOOLEAN') return 'true 或 false'
  return '请输入比较值或事实编码'
}

const handleNext = async () => {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  if (activeStep.value === 1) syncPredicate()
  activeStep.value++
}

const handleValidate = async () => {
  syncPredicate()
  validating.value = true
  try {
    validation.value = currentId.value
      ? await RuleEngineApi.validate(currentId.value)
      : await RuleEngineApi.validateDraft(formData)
    if (!validation.value.valid) message.warning('DSL 校验未通过')
  } finally {
    validating.value = false
  }
}

const handleSimulate = async () => {
  syncPredicate()
  simulating.value = true
  try {
    simulation.value = await RuleEngineApi.simulate({
      dsl: formData,
      ruleId: currentId.value,
      from: simulationRange.value[0],
      to: simulationRange.value[1],
      limit: 1000
    })
  } finally {
    simulating.value = false
  }
}

const handleSave = async () => {
  syncPredicate()
  saving.value = true
  try {
    const draft = currentId.value
      ? await RuleEngineApi.update(currentId.value, formData, currentVersion.value)
      : await RuleEngineApi.create(formData)
    currentId.value = draft.id
    currentVersion.value = draft.version
    message.success('规则草稿已保存')
    visible.value = false
    emit('success')
  } finally {
    saving.value = false
  }
}

const syncPredicate = () => {
  formData.when.predicate = {
    type: 'GROUP',
    groupOperator: expressionOperator.value,
    children: formData.when.predicate.children ?? []
  }
}

const syncConditionKeys = () => {
  conditionKeys.value = (formData.when.predicate.children ?? []).map(() => nextConditionKey())
}

let conditionSequence = 0
const nextConditionKey = () => `condition_${Date.now()}_${conditionSequence++}`

// 初始化阶段会调用默认值工厂，使用可提升的函数声明。
function defaultRule(): RuleDsl {
  return {
    dslVersion: '1.0',
    ruleCode: '',
    name: '',
    description: '',
    scope: { rootFact: 'power.lowVoltageNode' },
    when: {
      type: 'AGGREGATE',
      source: 'lowVoltage.productionDevices',
      window: { type: 'CONTINUOUS', duration: 'PT2H' },
      predicate: {
        type: 'GROUP',
        groupOperator: 'AND',
        children: [{ type: 'CONDITION', left: 'device.currentAmpere', operator: 'LT', right: 'device.currentPlanBaseCurrentAmpere', values: [] }]
      },
      having: { metric: 'MATCH_RATIO', operator: 'GE', value: 0.5 },
      baseline: null
    },
    then: [defaultAction('create_alarm'), defaultAction('show_popup')],
    triggerModes: ['SCHEDULE', 'MANUAL'],
    testSamples: []
  }
}

function defaultAction(id: string): RuleActionDsl {
  return {
    id,
    action: id === 'create_alarm' ? 'CREATE_ALARM' : 'SHOW_POPUP',
    params: {
      level: 'NORMAL',
      messageTemplate: '${rootObjectName}满足规则 ${name}，命中 ${matchedCount}/${totalCount}'
    },
    ...(id === 'show_popup'
      ? {
          repeat: {
            total: 3,
            next: 'AFTER_CLOSE' as const,
            delay: 'PT5M',
            counterScope: 'RECIPIENT' as const,
            stopOn: ['RECOVERED', 'PROCESSED', 'RULE_DISABLED'] as const,
            onExhausted: 'WAIT_FOR_NEW_EPISODE' as const,
            recheckBeforeDelivery: true
          }
        }
      : {})
  }
}

function defaultSimulationRange(): [string, string] {
  const end = new Date()
  const start = new Date(end.getTime() - 2 * 60 * 60 * 1000)
  return [start.toISOString(), end.toISOString()]
}

defineExpose({ open })
</script>

<style scoped>
.rule-workbench {
  min-height: 520px;
}

.rule-workbench__steps {
  margin-bottom: 20px;
}

.rule-grid {
  display: grid;
  gap: 16px;
}

.rule-grid--2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.rule-grid--3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.rule-grid--4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.rule-condition-editor,
.rule-action-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  padding: 16px;
}

.rule-condition-editor__header,
.rule-action-card__header,
.rule-footer,
.rule-simulation-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.rule-condition-editor__header {
  margin-bottom: 14px;
}

.rule-condition-row {
  display: grid;
  grid-template-columns: minmax(260px, 1.5fr) minmax(130px, 0.55fr) minmax(220px, 1fr) 36px;
  gap: 10px;
  align-items: center;
  margin-bottom: 10px;
}

.rule-condition-editor__joiner {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 16px;
  color: var(--el-text-color-regular);
}

.rule-action-list {
  display: grid;
  gap: 14px;
  margin-bottom: 14px;
}

.rule-action-card__header {
  margin-bottom: 14px;
}

.rule-muted {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 20px;
}

.rule-plan-summary {
  margin-bottom: 6px;
}

.rule-simulation-card {
  border-radius: 6px;
}

.rule-metric {
  margin-top: 4px;
  font-size: 20px;
  font-weight: 600;
}

.rule-footer {
  width: 100%;
}

@media (max-width: 1100px) {
  .rule-grid--3,
  .rule-grid--4 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .rule-grid--2,
  .rule-grid--3,
  .rule-grid--4,
  .rule-condition-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .rule-condition-editor__joiner,
  .rule-simulation-bar {
    align-items: stretch;
    flex-direction: column;
  }
}
</style>
