<template>
  <Drawer v-model="visible" :title="title" size="82%">
    <div v-loading="loading" class="rule-workbench min-h-[520px]">
      <div class="rule-workbench__steps mb-[20px]">
        <UiSteps :active="activeStep" finish-status="success" simple>
          <UiStep title="基础信息" />
          <UiStep title="触发条件" />
          <UiStep title="执行动作" />
          <UiStep title="校验模拟" />
        </UiSteps>
      </div>
      <UiForm ref="formRef" :model="formData" label-position="top" class="rule-form">
        <template v-if="activeStep === 0">
          <div class="rule-grid rule-grid--2 grid gap-[16px] grid-cols-[repeat(2,minmax(0,1fr))] max-bp-761:grid-cols-[minmax(0,1fr)]">
            <UiFormItem label="规则名称" prop="name" :rules="[{ required: true, message: '请输入规则名称' }]">
              <UiInput v-model="formData.name" maxlength="80" placeholder="请输入规则名称" />
            </UiFormItem>
            <UiFormItem label="规则编码" prop="ruleCode" :rules="[{ required: true, message: '请在名称中使用中文、字母或数字' }]">
              <UiInput :model-value="formData.ruleCode" readonly placeholder="填写名称后自动生成" />
            </UiFormItem>
          </div>
          <UiFormItem label="规则说明">
            <UiInput v-model="formData.description" type="textarea" :rows="3" maxlength="500" show-word-limit />
          </UiFormItem>
          <div class="rule-grid rule-grid--2 grid gap-[16px] grid-cols-[repeat(2,minmax(0,1fr))] max-bp-761:grid-cols-[minmax(0,1fr)]">
            <UiFormItem label="作用产品（不选表示全部）">
              <UiSelect v-model="selectedProductIds" multiple filterable clearable collapse-tags class="w-full"
                placeholder="可多选，产品维度按成员设备聚合">
                <UiOption v-for="target in productTargets" :key="target.id" :label="target.name" :value="target.id" />
              </UiSelect>
            </UiFormItem>
            <UiFormItem label="作用设备（不选表示全部）">
              <UiSelect v-model="selectedDeviceIds" multiple filterable clearable collapse-tags class="w-full"
                placeholder="可多选，与产品同时选择时取并集">
                <UiOption v-for="target in deviceTargets" :key="target.id" :label="target.name" :value="target.id" />
              </UiSelect>
            </UiFormItem>
          </div>
          <div v-if="catalog && (catalog.targets ?? []).length === 0" class="rule-muted mb-18px text-muted text-[12px] leading-[20px]">
            目录未返回作用对象：请确认后端已重启到新版本，且产品/设备已建立图节点；可从 /catalog 的 diagnostics 查看读取错误。
          </div>
          <div class="rule-grid rule-grid--3 grid gap-[16px] grid-cols-[repeat(3,minmax(0,1fr))] max-bp-1101:grid-cols-[repeat(2,minmax(0,1fr))] max-bp-761:grid-cols-[minmax(0,1fr)]">
            <UiFormItem label="根业务对象">
              <UiSelect v-model="formData.scope.rootFact" class="w-full" @change="handleRootFactChange">
                <UiOption
                  v-for="source in scopeSources"
                  :key="source.code"
                  :label="source.name"
                  :value="source.code"
                />
              </UiSelect>
            </UiFormItem>
            <UiFormItem label="触发模式">
              <UiSelect v-model="formData.triggerModes" multiple collapse-tags class="w-full">
                <UiOption label="周期复判" value="SCHEDULE" />
                <UiOption label="事件触发" value="EVENT" />
                <UiOption label="手动模拟" value="MANUAL" />
              </UiSelect>
              <div class="rule-muted mt-4px text-muted text-[12px] leading-[20px]">周期复判每 30 秒评估一次；手动模式通过列表页「立即执行」触发。</div>
              <div v-if="(formData.triggerModes ?? []).includes('BACKFILL')" class="rule-muted mt-4px text-muted text-[12px] leading-[20px]">
                历史回放已下线：草稿里的 BACKFILL 不会执行，保存时请改为其它模式。
              </div>
            </UiFormItem>
            <UiFormItem label="DSL 版本">
              <UiInput :model-value="catalog?.dslVersion" disabled />
            </UiFormItem>
          </div>
        </template>
        <RuleConditionEditor v-else-if="activeStep === 1" v-model="formData.when"
          :root-fact="formData.scope.rootFact" :sources="catalog?.sources ?? []" :facts="catalog?.facts ?? []"
          :catalog-targets="catalog?.targets ?? []" :selected-targets="formData.scope.targets ?? null" />
        <RuleActionsEditor v-else-if="activeStep === 2" v-model="formData.then"
          :definitions="catalog?.actions ?? []" :template-variables="catalog?.templateVariables ?? []"
          :fact-variables="visibleFactVariables" :when-type="formData.when.type" />
        <RuleSimulationPanel v-else v-model="simulationRange" :validation="validation" :simulation="simulation"
          :validating="validating" :simulating="simulating" @validate="handleValidate" @simulate="handleSimulate" />
      </UiForm>
    </div>
    <template #footer>
      <div class="rule-footer flex items-center justify-between gap-[12px] w-full">
        <UiButton @click="visible = false">取消</UiButton>
        <div>
          <UiButton v-if="activeStep > 0" @click="activeStep--">上一步</UiButton>
          <UiButton v-if="activeStep < 3" type="primary" @click="handleNext">下一步</UiButton>
          <UiButton v-else type="primary" :loading="saving" @click="handleSave">
            {{ formType === 'create' ? '保存草稿' : '保存修改' }}
          </UiButton>
        </div>
      </div>
    </template>
  </Drawer>
</template>
<script setup lang="ts">
import { UiForm, UiFormItem, UiInput, UiSelect, UiOption, UiButton, UiSteps, UiStep } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { computed, reactive, ref, watch } from 'vue'
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  RuleEngineService,
  type EntityId,
  type RuleCompileResult,
  type RuleDsl,
  type RuleFactCatalog,
  type RuleSimulation,
  type RuleTemplateVariableDefinition
} from '../../../../../shared/index.ts'
import { normalizeAlertLevel } from '../../../../../shared/index.ts'
import RuleConditionEditor from './RuleConditionEditor.vue'
import RuleActionsEditor from './RuleActionsEditor.vue'
import RuleSimulationPanel from './RuleSimulationPanel.vue'
import { factLabel, visibleFacts } from './fact-visibility.ts'
import { defaultMessageScript, defaultParamsFor, defaultRule, defaultSimulationRange } from './rule-defaults.mjs'
defineOptions({ name: 'RuleEngineForm' })
const emit = defineEmits<{ success: [] }>()
const engineService = useService(RuleEngineService)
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
// `EntityId`（number | string）—— 草稿 id 由后端给，可能是数字也可能是字符串；
// 写成 `ref<string>()` 时 `draft.id` 一赋就报「EntityId 不能赋给 string」。
const currentId = ref<EntityId>()
const currentVersion = ref(0)
const validation = ref<RuleCompileResult>()
const simulation = ref<RuleSimulation>()
const simulationRange = ref<[string, string]>(defaultSimulationRange())
const formData = reactive<RuleDsl>(defaultRule())
watch(() => formData.name, (name) => {
  if (formType.value !== 'create') return
  const key = identifierFromName(name, 59).toLowerCase()
  formData.ruleCode = key ? `rule_${key.replace(/^_/, '')}` : ''
}, { flush: 'sync' })
const title = computed(() => (formType.value === 'create' ? '新增通用规则' : '编辑通用规则'))
const scopeSources = computed(() => (catalog.value?.sources ?? []).filter((source) => source.code === source.rootFact))
const productTargets = computed(() => (catalog.value?.targets ?? []).filter((target) => target.type === 'product'))
const deviceTargets = computed(() => (catalog.value?.targets ?? []).filter((target) => target.type === 'device'))
// 动作页的「事实变量」与触发条件下拉共用同一收窄口径：来源、作用对象、挂载属性
// 任一变化都会同步反映，避免模板里出现当前规则根本拿不到的事实码。
const visibleFactVariables = computed<RuleTemplateVariableDefinition[]>(() => visibleFacts({
  facts: catalog.value?.facts ?? [],
  sources: catalog.value?.sources ?? [],
  currentSource: formData.when.source,
  catalogTargets: catalog.value?.targets ?? [],
  selectedTargets: formData.scope.targets ?? null,
}).map((fact) => ({
  code: fact.code,
  label: factLabel(fact),
  description: fact.description,
  scope: 'CONTEXT',
  group: 'FACT',
})))
const ensureTargets = () => {
  if (!formData.scope.targets) formData.scope.targets = { productIds: [], deviceIds: [] }
  formData.scope.targets.productIds ??= []
  formData.scope.targets.deviceIds ??= []
}
const selectedProductIds = computed({
  get: () => formData.scope.targets?.productIds ?? [],
  set: (ids: string[]) => {
    ensureTargets()
    formData.scope.targets!.productIds = ids
  }
})
const selectedDeviceIds = computed({
  get: () => formData.scope.targets?.deviceIds ?? [],
  set: (ids: string[]) => {
    ensureTargets()
    formData.scope.targets!.deviceIds = ids
  }
})
const open = async (type: 'create' | 'update', id?: string, step = 0) => {
  visible.value = true
  loading.value = true
  formType.value = type
  currentId.value = id
  activeStep.value = step
  validation.value = undefined
  simulation.value = undefined
  catalog.value = await engineService.catalog()
  if (type === 'update' && id) {
    const detail = await engineService.get(id)
    Object.assign(formData, detail.dsl)
    ensureTargets()
    // 历史 DSL 里的 NORMAL/WARN/ERROR/FATAL 归一为 1/3/5，保存后不再回退旧值。
    // 弹窗动作此前是「历史兼容」空参数，这里补一份正文模板，升级后立即能用。
    for (const action of formData.then ?? []) {
      action.params ??= {}
      if (action.action === 'CREATE_ALARM') {
        action.params.level = normalizeAlertLevel(action.params.level)
      }
      if (action.action === 'SHOW_POPUP') {
        action.params.level = normalizeAlertLevel(action.params.level)
        if (!action.params.messageTemplate) {
          action.params.messageTemplate = defaultParamsFor('SHOW_POPUP').messageTemplate
        }
      }
      if ((action.action === 'CREATE_ALARM' || action.action === 'SHOW_POPUP')
        && action.params.messageMode === 'SCRIPT'
        && !action.params.messageScript) {
        action.params.messageScript = defaultMessageScript()
      }
    }
    currentVersion.value = detail.version
    validation.value = detail.validation
  } else {
    Object.assign(formData, defaultRule())
    currentVersion.value = 0
  }
  loading.value = false
}
const handleRootFactChange = () => {
  const source = catalog.value?.sources.find((item) => item.rootFact === formData.scope.rootFact && item.code === item.rootFact)
  formData.when = { ...defaultRule().when, source: source?.code ?? '' }
}
const handleNext = async () => {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  activeStep.value++
}
const handleValidate = async () => {
  validating.value = true
  try {
    validation.value = await engineService.validateDraft(formData)
    if (!validation.value.valid) message.warning('DSL 校验未通过')
  } finally {
    validating.value = false
  }
}
const handleSimulate = async () => {
  simulating.value = true
  try {
    simulation.value = await engineService.simulate({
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
  saving.value = true
  try {
    const draft = currentId.value
      ? await engineService.update(currentId.value, formData, currentVersion.value)
      : await engineService.create(formData)
    currentId.value = draft.id
    currentVersion.value = draft.version
    message.success('规则草稿已保存')
    visible.value = false
    emit('success')
  } finally {
    saving.value = false
  }
}
defineExpose({ open })
</script>
