<template>
  <div class="rule-action-list">
    <div v-for="(action, index) in actions" :key="action.id" class="rule-action-card">
      <div class="rule-action-card__header">
        <div>
          <span class="font-600">{{ actionDefinition(action.action)?.name ?? action.action }}</span>
          <el-tag v-if="actionDefinition(action.action)?.highRisk" type="danger" size="small" class="ml-8px">
            高风险
          </el-tag>
          <el-tag v-if="isDeprecated(action.action)" type="info" size="small" class="ml-8px">已弃用</el-tag>
        </div>
        <el-button text type="danger" :disabled="actions.length <= 1" @click="removeAction(index)">
          <Icon icon="ep:delete" />
        </el-button>
      </div>
      <div class="rule-grid rule-grid--3">
        <el-form-item label="动作 ID">
          <el-input v-model="action.id" placeholder="例如 idle_alarm" />
        </el-form-item>
        <el-form-item label="动作类型">
          <el-select v-model="action.action" class="w-full" @change="handleTypeChange(action)">
            <el-option
              v-for="definition in selectableDefinitions()"
              :key="definition.type"
              :label="definition.name"
              :value="definition.type"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="依赖动作">
          <el-select v-model="action.dependsOn" clearable class="w-full" placeholder="无（与其他动作并行）">
            <el-option
              v-for="candidate in actions.slice(0, index)"
              :key="candidate.id"
              :label="candidate.id"
              :value="candidate.id"
            />
          </el-select>
          <div class="rule-muted">仅能选前面的动作；前序未成功时本动作记 BLOCKED，不执行。</div>
        </el-form-item>
      </div>

      <div v-if="isDeprecated(action.action)" class="rule-action-deprecated">
        该动作已由通知策略承载，历史规则运行时记 SKIPPED。收件人、渠道与消息模板请在「通知策略」配置。
      </div>

      <template v-if="action.action === 'CREATE_ALARM'">
        <div class="rule-grid rule-grid--3">
          <el-form-item label="告警等级">
            <el-select v-model="action.params.level" class="w-full">
              <el-option
                v-for="level in ALERT_LEVELS"
                :key="level.value"
                :label="level.label"
                :value="level.value"
              />
            </el-select>
          </el-form-item>
        </div>
        <TemplateField
          label="消息模板"
          :model-value="textParam(action, 'messageTemplate')"
          :variables="usableVariables"
          :warnings="templateWarnings(action, 'messageTemplate')"
          placeholder="${rootObjectName}满足规则 ${ruleName}，命中 ${matchedCount}/${totalCount}"
          @update:model-value="setParam(action, 'messageTemplate', $event)"
        />
        <div class="rule-muted">
            这里是告警正文的唯一来源：先写告警记录，再由通知策略的渠道模板用 ${alarmContent} 引用。
            设备名、规则名请在此处用 ${rootObjectName} / ${ruleName} 填写；温度等实时值请引用目录里的遥测事实变量，不要写死数字。
        </div>
      </template>

      <template v-else-if="action.action === 'CREATE_WORK_ORDER'">
        <div class="rule-grid rule-grid--3">
          <el-form-item label="优先级">
            <el-select v-model="action.params.priority" clearable class="w-full" placeholder="默认">
              <el-option label="低" value="LOW" />
              <el-option label="中" value="NORMAL" />
              <el-option label="高" value="HIGH" />
              <el-option label="紧急" value="URGENT" />
            </el-select>
          </el-form-item>
        </div>
        <TemplateField
          label="标题模板"
          :model-value="textParam(action, 'title')"
          :variables="usableVariables"
          :warnings="templateWarnings(action, 'title')"
          placeholder="例如 ${rootObjectName} 待处理告警"
          @update:model-value="setParam(action, 'title', $event)"
        />
        <TemplateField
          label="描述模板"
          :model-value="textParam(action, 'description')"
          :variables="usableVariables"
          :warnings="templateWarnings(action, 'description')"
          placeholder="可引用设备名称、规则名称、遥测事实等变量"
          @update:model-value="setParam(action, 'description', $event)"
        />
        <div class="rule-muted">写入待办表（state=OPEN）由宿主工单流程消费；当前触发周期按规则 + 动作幂等。</div>
      </template>

      <template v-else-if="action.action === 'DEVICE_ACTION'">
        <div class="rule-grid rule-grid--3">
          <el-form-item label="目标设备">
            <el-select v-model="action.params.target" class="w-full" filterable clearable allow-create default-first-option
              placeholder="留空=命中的作用对象">
              <el-option v-for="target in deviceTargetOptions" :key="target.id" :label="target.name" :value="target.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="动作标识">
            <el-select v-model="action.params.command" class="w-full" filterable allow-create default-first-option>
              <el-option v-for="type in deviceCommands" :key="type.value" :label="type.label" :value="type.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="要求在线">
            <el-switch v-model="action.params.requireOnline" />
          </el-form-item>
        </div>
        <div class="rule-grid rule-grid--3">
          <el-form-item v-if="action.params.command === 'INVOKE_METHOD'" label="方法标识">
            <el-select v-model="action.params.methodKey" class="w-full" filterable clearable allow-create default-first-option
              placeholder="调用的设备方法标识">
              <el-option v-for="candidate in controlCandidates(action, 'actions')" :key="candidate.key"
                :label="`${candidate.name}（${candidate.key}）`" :value="candidate.key" />
            </el-select>
          </el-form-item>
          <el-form-item v-else label="属性标识">
            <el-select v-model="action.params.propertyKey" class="w-full" filterable clearable allow-create default-first-option
              placeholder="写入的设备属性标识">
              <el-option v-for="candidate in controlCandidates(action, 'properties')" :key="candidate.key"
                :label="controlPropertyLabel(candidate)" :value="candidate.key"
                :disabled="candidate.writable === false" />
            </el-select>
          </el-form-item>
        </div>
        <TemplateField
          label="写入值（模板）"
          :model-value="textParam(action, 'value')"
          :variables="usableVariables"
          :warnings="templateWarnings(action, 'value')"
          placeholder="留空取事实 value；支持 ${device.telemetry.xxx}"
          @update:model-value="setParam(action, 'value', $event)"
        />
        <div class="rule-grid rule-grid--4">
          <el-form-item label="高风险">
            <el-switch v-model="action.params.highRisk" />
          </el-form-item>
          <el-form-item label="已人工确认">
            <el-switch v-model="action.params.confirmed" />
          </el-form-item>
          <el-form-item label="生效起(UTC)">
            <el-input-number v-model="action.params.startHour" :min="0" :max="23" controls-position="right" class="w-full" />
          </el-form-item>
          <el-form-item label="生效止(UTC)">
            <el-input-number v-model="action.params.endHour" :min="0" :max="23" controls-position="right" class="w-full" />
          </el-form-item>
        </div>
        <div class="rule-muted">
          高风险默认需勾选「已人工确认」才下发；时段留空表示全天可执行；返回「已受理」不等于现场完成。
        </div>
      </template>

      <div v-if="allVariables.length === 0" class="rule-muted">
        目录未返回模板变量清单，请确认后端已升级；变量仍可手动填写。
      </div>
    </div>
    <el-button plain type="primary" @click="addAction">
      <Icon icon="ep:plus" class="mr-4px" />添加动作
    </el-button>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { ALERT_LEVELS } from '../../../../../shared/index.ts'
import type {
  RuleActionDsl,
  RuleActionDefinition,
  RuleCatalogTarget,
  RuleControlCandidate,
  RuleTemplateVariableDefinition,
  RuleWhenType,
} from '../../../../../shared/index.ts'
import { defaultAction, defaultParamsFor } from './rule-defaults.mjs'
import TemplateField from './TemplateField.vue'

const actions = defineModel<RuleActionDsl[]>({ required: true })
const props = defineProps<{
  definitions: RuleActionDefinition[]
  templateVariables?: RuleTemplateVariableDefinition[]
  /** 与触发条件下拉同口径的动态事实；未传时退回目录全集。 */
  factVariables?: RuleTemplateVariableDefinition[]
  whenType?: RuleWhenType
  /** 目录作用对象（产品/设备），供设备动作按设备联动点位/方法候选。 */
  catalogTargets?: RuleCatalogTarget[]
  /** 规则作用设备 id 列表；动作未指定目标设备时回退合并这些设备的候选。 */
  selectedDeviceIds?: string[]
}>()

const actionDefinition = (type: string) => props.definitions.find((item) => item.type === type)
// 弹窗提醒 / 发送通知已弃用，不再允许新增；历史 DSL 仍可通过 actionDefinition 回显名称。
const DEPRECATED_ACTIONS = new Set(['SHOW_POPUP', 'SEND_NOTIFICATION'])
const isDeprecated = (type: string) => DEPRECATED_ACTIONS.has(type)
const selectableDefinitions = () => props.definitions.filter((item) => !DEPRECATED_ACTIONS.has(item.type))

const deviceCommands = [
  { value: 'WRITE_PROPERTY', label: '写设备属性' },
  { value: 'INVOKE_METHOD', label: '调设备方法' },
]

/**
 * 固定变量取目录清单，动态事实取触发条件同口径的可见集合（前端现算），
 * 不用 catalog.templateVariables 里未经收窄的全量事实，避免 26 个事实码灌进模板。
 */
const allVariables = computed(() => {
  const base = (props.templateVariables ?? []).filter((item) => item.group !== 'FACT')
  const facts = props.factVariables ?? (props.templateVariables ?? []).filter((item) => item.group === 'FACT')
  const merged = new Map<string, RuleTemplateVariableDefinition>()
  for (const item of [...base, ...facts]) merged.set(item.code, item)
  return [...merged.values()]
})
/** 聚合专有变量在单条件规则下不注入上下文，隐藏以免误用。 */
const usableVariables = computed(() =>
  allVariables.value.filter(
    (item) => props.whenType === 'AGGREGATE' || item.scope !== 'AGGREGATE',
  ),
)

const textParam = (action: RuleActionDsl, key: string): string => {
  const value = action.params?.[key]
  return value == null ? '' : String(value)
}
const setParam = (action: RuleActionDsl, key: string, value: string) => {
  if (!action.params) action.params = {}
  if (value === '') delete action.params[key]
  else action.params[key] = value
}

const deviceTargetOptions = computed(() => (props.catalogTargets ?? []).filter((target) => target.type === 'device'))

/**
 * 取当前动作的点位/方法候选：动作显式指定了目标设备就只列该设备的候选；
 * 未指定时回退合并规则作用设备清单上的候选（多设备取并集，键去重）。
 */
const controlCandidates = (action: RuleActionDsl, kind: 'properties' | 'actions'): readonly RuleControlCandidate[] => {
  const targetId = textParam(action, 'target')
  const picked = (props.catalogTargets ?? []).find((target) => target.id === targetId)
  if (picked) {
    return kind === 'properties' ? (picked.controlProperties ?? []) : (picked.controlActions ?? [])
  }
  const merged = new Map<string, RuleControlCandidate>()
  for (const id of props.selectedDeviceIds ?? []) {
    const target = (props.catalogTargets ?? []).find((item) => item.id === id)
    const list = kind === 'properties' ? (target?.controlProperties ?? []) : (target?.controlActions ?? [])
    for (const candidate of list) {
      if (!merged.has(candidate.key)) merged.set(candidate.key, candidate)
    }
  }
  return [...merged.values()]
}

/** 属性候选项标签：模型声明只读的后缀「只读」，便于在下拉里区分。 */
const controlPropertyLabel = (candidate: RuleControlCandidate): string => {
  const base = `${candidate.name}（${candidate.key}）`
  return candidate.writable === false ? `${base} · 只读` : base
}

/** 前端即时提示，与后端 RuleCompiler.validateTemplateVariables 同口径。 */
const templateWarnings = (action: RuleActionDsl, key: string): string[] => {
  const template = textParam(action, key)
  if (!template) return []
  const warnings: string[] = []
  const declared = new Map(allVariables.value.map((item) => [item.code, item]))
  const used = new Set<string>()
  const pattern = /\$\{([A-Za-z0-9_.-]+)\}/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(template)) !== null) used.add(match[1])
  const unknown = [...used].filter((code) => !declared.has(code))
  if (unknown.length) warnings.push(`未知变量 ${unknown.join('、')}：将原样保留，请从上方可用变量点击插入`)
  if (props.whenType !== 'AGGREGATE') {
    const aggregateOnly = [...used].filter((code) => declared.get(code)?.scope === 'AGGREGATE')
    if (aggregateOnly.length) warnings.push(`${aggregateOnly.join('、')} 仅聚合规则可用`)
  }
  return warnings
}

const handleTypeChange = (action: RuleActionDsl) => {
  // 切换动作类型时重置为该类型的默认参数，避免残留其它动作的字段造成误读。
  action.params = defaultParamsFor(action.action)
}

const addAction = () => actions.value.push(defaultAction(`action_${actions.value.length + 1}`))
const removeAction = (index: number) => actions.value.splice(index, 1)
</script>
<style scoped src="./rule-form.css"></style>
