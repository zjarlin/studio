<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { JsonValue, ScadaAction, ScadaActionType } from '@scada-kernel/types/scada.ts'
import { SCADA_ACTION_TYPES } from '@scada-kernel/graphics/events.mjs'
import { graphicsMessages } from './messages'
import DialogActionFields from './DialogActionFields.vue'
import HttpActionFields from './HttpActionFields.vue'

const props = withDefaults(
  defineProps<{
    action: ScadaAction
    editing: boolean
    /** 接口资产：HTTP 动作引用 Postman 式配方，而不是在节点里散落 URL。 */
    apiAssets?: { code: string; name: string }[]
  }>(),
  { apiAssets: () => [] }
)
const emit = defineEmits<{
  update: [patch: Partial<ScadaAction>]
  'change-type': [type: ScadaActionType]
  remove: []
}>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

// 草稿只保留「正在输入且还没解析成功」的 JSON；提交后动作对象仍是唯一真相源。
const draft = ref<string | null>(null)
const invalid = ref(false)

watch(
  () => [props.action.type, props.action.value],
  () => {
    draft.value = null
    invalid.value = false
  }
)

function hasValue(type: ScadaActionType) {
  return ['SET_VARIABLE', 'WRITE_DEVICE', 'RUN_FLOW', 'RUN_SCRIPT', 'HTTP_REQUEST'].includes(type)
}

function actionValue() {
  return draft.value ?? (props.action.value === undefined ? '' : JSON.stringify(props.action.value))
}

function updateValue(event: Event) {
  const next = text(event)
  draft.value = next
  // JSON.parse 的结果一定是 JSON 值；声明成 JsonValue 让动作协议保持类型一致。
  let value: JsonValue | undefined
  try {
    value = next.trim() ? (JSON.parse(next) as JsonValue) : undefined
  } catch {
    invalid.value = true
    return
  }
  invalid.value = false
  draft.value = null
  emit('update', { value })
}

function targetPlaceholder(type: ScadaActionType) {
  if (type === 'WRITE_DEVICE') return t('actionDeviceTarget')
  if (type === 'SET_VARIABLE') return t('actionVariableTarget')
  return t('actionHttpTarget')
}

function text(event: Event) {
  return (event.target as HTMLInputElement).value
}

function number(event: Event) {
  return Number((event.target as HTMLInputElement).value)
}
</script>

<template>
  <div class="event-action">
    <select
      :value="action.type"
      :disabled="!editing"
      :aria-label="t('actionType')"
      @change="emit('change-type', text($event) as ScadaActionType)"
    >
      <option v-for="actionType in SCADA_ACTION_TYPES" :key="actionType" :value="actionType">
        {{ t('actions.' + actionType) }}
      </option>
    </select>
    <input
      v-if="action.type === 'SHOW_MESSAGE'"
      :value="action.message ?? ''"
      :disabled="!editing"
      :placeholder="t('actionMessage')"
      @change="emit('update', { message: text($event) })"
    />
    <DialogActionFields
      v-else-if="action.type === 'SHOW_DIALOG'"
      :action="action"
      :editing="editing"
      @update="emit('update', $event)"
    />
    <input
      v-else-if="action.type === 'RUN_FLOW'"
      :value="action.flowKey ?? ''"
      :disabled="!editing"
      :placeholder="t('actionFlow')"
      @change="emit('update', { flowKey: text($event) })"
    />
    <input
      v-else-if="action.type === 'RUN_SCRIPT'"
      :value="action.scriptCode ?? ''"
      :disabled="!editing"
      :placeholder="t('actionScript')"
      @change="emit('update', { scriptCode: text($event) })"
    />
    <input
      v-else-if="action.type === 'OPEN_SCREEN'"
      :value="action.screenKey ?? ''"
      :disabled="!editing"
      :placeholder="t('actionScreen')"
      @change="emit('update', { screenKey: text($event) })"
    />
    <template v-else-if="action.type === 'SET_STATE'">
      <input
        :value="action.stateKey ?? ''"
        :disabled="!editing"
        :placeholder="t('actionStateKeyPlaceholder')"
        :aria-label="t('actionStateKey')"
        @change="emit('update', { stateKey: text($event) })"
      />
      <select
        :value="action.operator ?? 'set'"
        :disabled="!editing"
        :aria-label="t('actionStateOperator')"
        @change="emit('update', { operator: text($event) as 'set' | 'toggle' })"
      >
        <option value="set">{{ t('actionStateSet') }}</option>
        <option value="toggle">{{ t('actionStateToggle') }}</option>
      </select>
      <input
        v-if="(action.operator ?? 'set') === 'set'"
        :value="action.value === undefined ? 'true' : JSON.stringify(action.value)"
        :disabled="!editing"
        :placeholder="t('actionValue')"
        :aria-label="t('actionValue')"
        @change="updateValue"
      />
    </template>
    <input
      v-else-if="action.type === 'DELAY'"
      type="number"
      min="0"
      max="86400000"
      :value="action.delayMillis ?? 0"
      :disabled="!editing"
      :placeholder="t('actionDelay')"
      @change="emit('update', { delayMillis: number($event) })"
    />
    <HttpActionFields
      v-else-if="action.type === 'HTTP_REQUEST'"
      :action="action"
      :api-assets="apiAssets"
      :editing="editing"
      @update="emit('update', $event)"
    />
    <input
      v-else
      :value="action.target ?? ''"
      :disabled="!editing"
      :placeholder="targetPlaceholder(action.type)"
      @change="emit('update', { target: text($event) })"
    />
    <label v-if="hasValue(action.type)" class="event-action__value">
      {{ t('actionValue') }}
      <textarea
        :value="actionValue()"
        :disabled="!editing"
        :placeholder="t('actionValuePlaceholder', { objectExample: JSON.stringify({ key: 'value' }) })"
        :aria-label="t('actionValue')"
        :aria-invalid="invalid || false"
        @change="updateValue"
      />
      <span v-if="invalid" role="alert">{{ t('actionValueInvalid') }}</span>
    </label>
    <button
      type="button"
      class="danger event-action__remove"
      :disabled="!editing"
      @click="emit('remove')"
    >
      {{ t('removeAction') }}
    </button>
  </div>
</template>

<style scoped src="./event-bindings.css"></style>
