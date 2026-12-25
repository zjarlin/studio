<template>
  <div class="rule-action-list grid gap-[14px] mb-[14px]">
    <div class="rule-action-picker grid grid-cols-[repeat(2,minmax(0,1fr))] gap-[12px] max-bp-761:grid-cols-[minmax(0,1fr)]">
      <RuleActionChoice v-model="popupEnabled" :disabled="popupLocked" :title="popupName"
        description="命中时向在线用户推送右上角弹窗，不写告警记录" />
      <RuleActionChoice v-model="alarmEnabled" :disabled="alarmLocked" :title="alarmName"
        description="写入告警库，并按通知策略派发收件人与渠道" />
    </div>

    <div v-if="popupAction" class="rule-action-card border border-solid border-line-lighter rounded-[6px] p-[16px]">
      <div class="rule-action-card__header flex items-center justify-between gap-[12px] mb-[14px]">
        <div>
          <span class="font-600">{{ popupName }}</span>
          <UiTag type="success" size="small" class="ml-8px">实时</UiTag>
        </div>
      </div>
      <div class="rule-grid rule-grid--3 grid gap-[16px] grid-cols-[repeat(3,minmax(0,1fr))] max-bp-1101:grid-cols-[repeat(2,minmax(0,1fr))] max-bp-761:grid-cols-[minmax(0,1fr)]">
        <UiFormItem label="通知等级">
          <UiSelect v-model="popupAction.params.level" class="w-full">
            <UiOption
              v-for="level in ALERT_LEVELS"
              :key="level.value"
              :label="level.label"
              :value="level.value"
            />
          </UiSelect>
        </UiFormItem>
      </div>
      <UiFormItem label="文案来源">
        <UiRadioGroup
          :model-value="messageModeOf(popupAction)"
          size="small"
          @update:model-value="setMessageMode(popupAction, $event)"
        >
          <UiRadioButton value="TEMPLATE">变量模板</UiRadioButton>
          <UiRadioButton value="SCRIPT">TypeScript 回调</UiRadioButton>
        </UiRadioGroup>
      </UiFormItem>
      <TemplateField
        v-if="messageModeOf(popupAction) === 'TEMPLATE'"
        label="弹窗内容"
        :model-value="textParam(popupAction, 'messageTemplate')"
        :variables="usableVariables"
        :warnings="templateWarnings(popupAction, 'messageTemplate')"
        placeholder="${rootObjectName}满足规则 ${ruleName}"
        @update:model-value="setParam(popupAction, 'messageTemplate', $event)"
      />
      <template v-else>
        <UiFormItem label="TypeScript 回调">
          <MessageScriptEditor
            :model-value="scriptOf(popupAction)"
            :height="260"
            @update:model-value="setScript(popupAction, $event)"
          />
        </UiFormItem>
        <div class="rule-muted mb-8px text-muted text-[12px] leading-[20px]">
          必须 `export default (datas: RuleMessageDatas) => string`，或 `export function render(datas)`。
          datas 提供 rootObjectName / ruleName / facts / value / matchedCount / totalCount / matchRatio；
          脚本抛错或返回空串时回退到下方兜底模板。脚本在服务端规则进程内执行，仅受信规则作者可编辑，请避免死循环。
        </div>
        <TemplateField
          label="兜底模板（脚本失败时使用）"
          :model-value="textParam(popupAction, 'messageTemplate')"
          :variables="usableVariables"
          :warnings="templateWarnings(popupAction, 'messageTemplate')"
          placeholder="${rootObjectName}满足规则 ${ruleName}"
          @update:model-value="setParam(popupAction, 'messageTemplate', $event)"
        />
      </template>
      <div class="rule-muted text-muted text-[12px] leading-[20px]">
        命中后立即向本租户下已连接的用户推送右上角弹窗；不写告警记录，也不经过通知策略。
        升级前已配置的「弹窗提醒」规则从本次起按新语义推送。
      </div>
    </div>

    <div v-if="alarmAction" class="rule-action-card border border-solid border-line-lighter rounded-[6px] p-[16px]">
      <div class="rule-action-card__header flex items-center justify-between gap-[12px] mb-[14px]">
        <div>
          <span class="font-600">{{ alarmName }}</span>
        </div>
      </div>
      <div class="rule-grid rule-grid--3 grid gap-[16px] grid-cols-[repeat(3,minmax(0,1fr))] max-bp-1101:grid-cols-[repeat(2,minmax(0,1fr))] max-bp-761:grid-cols-[minmax(0,1fr)]">
        <UiFormItem label="告警等级">
          <UiSelect v-model="alarmAction.params.level" class="w-full">
            <UiOption
              v-for="level in ALERT_LEVELS"
              :key="level.value"
              :label="level.label"
              :value="level.value"
            />
          </UiSelect>
        </UiFormItem>
      </div>
      <UiFormItem label="文案来源">
        <UiRadioGroup
          :model-value="messageModeOf(alarmAction)"
          size="small"
          @update:model-value="setMessageMode(alarmAction, $event)"
        >
          <UiRadioButton value="TEMPLATE">变量模板</UiRadioButton>
          <UiRadioButton value="SCRIPT">TypeScript 回调</UiRadioButton>
        </UiRadioGroup>
      </UiFormItem>
      <TemplateField
        v-if="messageModeOf(alarmAction) === 'TEMPLATE'"
        label="告警消息"
        :model-value="textParam(alarmAction, 'messageTemplate')"
        :variables="usableVariables"
        :warnings="templateWarnings(alarmAction, 'messageTemplate')"
        placeholder="${rootObjectName}满足规则 ${ruleName}，命中 ${matchedCount}/${totalCount}"
        @update:model-value="setParam(alarmAction, 'messageTemplate', $event)"
      />
      <template v-else>
        <UiFormItem label="TypeScript 回调">
          <MessageScriptEditor
            :model-value="scriptOf(alarmAction)"
            :height="260"
            @update:model-value="setScript(alarmAction, $event)"
          />
        </UiFormItem>
        <div class="rule-muted mb-8px text-muted text-[12px] leading-[20px]">
          必须 `export default (datas: RuleMessageDatas) => string`，或 `export function render(datas)`。
          datas 提供 rootObjectName / ruleName / facts / value / matchedCount / totalCount / matchRatio；
          脚本抛错或返回空串时回退到下方兜底模板。脚本在服务端规则进程内执行，仅受信规则作者可编辑，请避免死循环。
        </div>
        <TemplateField
          label="兜底模板（脚本失败时使用）"
          :model-value="textParam(alarmAction, 'messageTemplate')"
          :variables="usableVariables"
          :warnings="templateWarnings(alarmAction, 'messageTemplate')"
          placeholder="${rootObjectName}满足规则 ${ruleName}，命中 ${matchedCount}/${totalCount}"
          @update:model-value="setParam(alarmAction, 'messageTemplate', $event)"
        />
      </template>
      <div class="rule-muted text-muted text-[12px] leading-[20px]">
        写入告警库后由通知策略按收件人与渠道派发；这里是告警正文的唯一来源，
        渠道模板可通过 ${alarmContent} 引用。条件恢复时自动置为已恢复。
      </div>
    </div>

    <div v-if="legacyActions.length" class="rule-action-card border border-solid border-line-lighter rounded-[6px] p-[16px]">
      <div class="rule-action-card__header flex items-center justify-between gap-[12px] mb-[14px]">
        <span class="font-600">历史动作</span>
      </div>
      <div class="rule-muted mb-8px text-muted text-[12px] leading-[20px]">
        当前编辑器只内置「{{ popupName }}」和「{{ alarmName }}」。以下动作会在保存时原样保留；
        需要移除请点右侧删除。
      </div>
      <div v-for="action in legacyActions" :key="action.id" class="rule-legacy-action flex items-center justify-between gap-[12px] py-[6px] border-t border-solid border-line-lighter">
        <span>
          {{ actionDefinition(action.action)?.name ?? action.action }}
          <span class="rule-muted text-muted text-[12px] leading-[20px]">· {{ action.id }}</span>
        </span>
        <UiButton text type="danger" @click="removeAction(action)">
          <Icon icon="ep:delete" />
        </UiButton>
      </div>
    </div>

    <div v-if="!popupAction && !alarmAction" class="rule-muted text-muted text-[12px] leading-[20px]">
      至少选择一个执行动作。
    </div>

    <div v-if="allVariables.length === 0" class="rule-muted text-muted text-[12px] leading-[20px]">
      目录未返回模板变量清单，请确认后端已升级；变量仍可手动填写。
    </div>
  </div>
</template>
<script setup lang="ts">
import { UiTag, UiFormItem, UiSelect, UiOption, UiRadioGroup, UiRadioButton, UiButton } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { ALERT_LEVELS } from '../../../../../shared/index.ts'
import type {
  RuleActionDsl,
  RuleActionDefinition,
  RuleActionType,
  RuleMessageMode,
  RuleTemplateVariableDefinition,
  RuleWhenType,
} from '../../../../../shared/index.ts'
import { defaultAction, defaultMessageScript } from './rule-defaults.mjs'
import MessageScriptEditor from './MessageScriptEditor.vue'
import TemplateField from './TemplateField.vue'
import RuleActionChoice from './RuleActionChoice.vue'

const actions = defineModel<RuleActionDsl[]>({ required: true })
const props = defineProps<{
  definitions: RuleActionDefinition[]
  templateVariables?: RuleTemplateVariableDefinition[]
  /** 与触发条件下拉同口径的动态事实；未传时退回目录全集。 */
  factVariables?: RuleTemplateVariableDefinition[]
  whenType?: RuleWhenType
}>()

const MANAGED_ACTIONS = new Set<RuleActionType>(['CREATE_ALARM', 'SHOW_POPUP'])
const actionDefinition = (type: string) => props.definitions.find((item) => item.type === type)
const popupName = computed(() => actionDefinition('SHOW_POPUP')?.name ?? 'WebSocket 弹窗通知')
const alarmName = computed(() => actionDefinition('CREATE_ALARM')?.name ?? '入告警库')

const popupActions = computed(() => actions.value.filter((item) => item.action === 'SHOW_POPUP'))
const alarmActions = computed(() => actions.value.filter((item) => item.action === 'CREATE_ALARM'))
const popupAction = computed(() => popupActions.value[0])
const alarmAction = computed(() => alarmActions.value[0])
// 多出来的同类动作（历史 DSL 可能重复）和旧类型一起只读展示，不能被静默吞掉。
const legacyActions = computed(() => [
  ...actions.value.filter((item) => !MANAGED_ACTIONS.has(item.action)),
  ...popupActions.value.slice(1),
  ...alarmActions.value.slice(1),
])

const nextActionId = (preferred: string) => {
  if (!actions.value.some((item) => item.id === preferred)) return preferred
  let index = 2
  while (actions.value.some((item) => item.id === `${preferred}_${index}`)) index += 1
  return `${preferred}_${index}`
}
const ensureAction = (action: RuleActionType, id: string) => {
  if (actions.value.some((item) => item.action === action)) return
  actions.value.push(defaultAction(nextActionId(id), action))
}
const clearDependents = (removedIds: ReadonlySet<string>) => {
  if (removedIds.size === 0) return
  for (const action of actions.value) {
    if (action.dependsOn !== undefined && removedIds.has(action.dependsOn)) delete action.dependsOn
  }
}
const dropActions = (action: RuleActionType) => {
  const removedIds = new Set<string>()
  for (let index = actions.value.length - 1; index >= 0; index -= 1) {
    const current = actions.value[index]
    if (current?.action !== action) continue
    removedIds.add(current.id)
    actions.value.splice(index, 1)
  }
  clearDependents(removedIds)
}

// 多选：两种动作互不排斥，但至少保留一个，避免存出 `then: []` 的无效规则。
const popupLocked = computed(() => popupAction.value !== undefined
  && alarmAction.value === undefined
  && legacyActions.value.length === 0)
const alarmLocked = computed(() => alarmAction.value !== undefined
  && popupAction.value === undefined
  && legacyActions.value.length === 0)

const popupEnabled = computed({
  get: () => popupAction.value !== undefined,
  set: (enabled: boolean) => {
    if (enabled) ensureAction('SHOW_POPUP', 'websocket_popup')
    else if (alarmAction.value !== undefined || legacyActions.value.length > 0) dropActions('SHOW_POPUP')
  },
})
const alarmEnabled = computed({
  get: () => alarmAction.value !== undefined,
  set: (enabled: boolean) => {
    if (enabled) ensureAction('CREATE_ALARM', 'create_alarm')
    else if (popupAction.value !== undefined || legacyActions.value.length > 0) dropActions('CREATE_ALARM')
  },
})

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

const scriptOf = (action: RuleActionDsl): string =>
  typeof action.params?.messageScript === 'string' ? action.params.messageScript : ''
const messageModeOf = (action: RuleActionDsl): RuleMessageMode =>
  action.params?.messageMode === 'SCRIPT' ? 'SCRIPT' : 'TEMPLATE'
const setScript = (action: RuleActionDsl, value: string) => {
  if (!action.params) action.params = {}
  action.params.messageScript = value
}
const setMessageMode = (action: RuleActionDsl, mode: string | number | boolean | undefined) => {
  if (!action.params) action.params = {}
  const next = mode === 'SCRIPT' ? 'SCRIPT' : 'TEMPLATE'
  action.params.messageMode = next
  if (next === 'SCRIPT' && scriptOf(action).trim() === '') {
    action.params.messageScript = defaultMessageScript()
  }
}

const textParam = (action: RuleActionDsl, key: string): string => {
  const value = action.params?.[key]
  return value == null ? '' : String(value)
}
const setParam = (action: RuleActionDsl, key: string, value: string) => {
  if (!action.params) action.params = {}
  if (value === '') delete action.params[key]
  else action.params[key] = value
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

const removeAction = (target: RuleActionDsl) => {
  const index = actions.value.indexOf(target)
  if (index < 0) return
  actions.value.splice(index, 1)
  clearDependents(new Set([target.id]))
}
</script>
