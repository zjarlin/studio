<script setup lang="ts">
import { ref, toRaw, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { CANVAS_EVENT_TYPES } from '../../../../common/canvas-kernel/src/events/event-map.mjs'
import type { JsonValue, ScadaAction, ScadaActionType } from '../types/scada'
import { SCADA_ACTION_TYPES, type DrawingEventBinding } from './events.mjs'
import { graphicsMessages } from './messages'
import type { DrawingNode, DrawingShape } from './scene.mjs'

const props = defineProps<{
  node: DrawingNode | DrawingShape
  editing: boolean
  update: (patch: { eventBindings: DrawingEventBinding[] }) => void
}>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

const valueDrafts = ref<Record<string, string>>({})
const valueErrors = ref<Record<string, boolean>>({})

function resetValueDrafts() {
  valueDrafts.value = {}
  valueErrors.value = {}
}

watch(() => props.node.id, resetValueDrafts)

function hasValue(type: string) {
  return ['SET_VARIABLE', 'WRITE_DEVICE', 'RUN_FLOW', 'RUN_SCRIPT', 'HTTP_REQUEST'].includes(type)
}

function actionValue(action: ScadaAction, key: string) {
  return valueDrafts.value[key] ?? (action.value === undefined ? '' : JSON.stringify(action.value))
}

function updateValue(bindingIndex: number, actionIndex: number, event: Event) {
  const key = `${bindingIndex}:${actionIndex}`
  const draft = text(event)
  valueDrafts.value[key] = draft
  // JSON.parse 的结果一定是 JSON 值；声明成 JsonValue 让动作协议保持类型一致。
  let value: JsonValue | undefined
  try {
    value = draft.trim() ? (JSON.parse(draft) as JsonValue) : undefined
  } catch {
    valueErrors.value[key] = true
    return
  }
  delete valueErrors.value[key]
  delete valueDrafts.value[key]
  updateAction(bindingIndex, actionIndex, { value })
}

function bindings() {
  return structuredClone(toRaw(props.node.eventBindings ?? []))
}

function commit(next: DrawingEventBinding[]) {
  props.update({ eventBindings: next })
}

function targetPlaceholder(type: string) {
  if (type === 'WRITE_DEVICE') return t('actionDeviceTarget')
  if (type === 'SET_VARIABLE') return t('actionVariableTarget')
  return t('actionHttpTarget')
}

function addBinding() {
  commit([...bindings(), { event: 'CLICK', actions: [] }])
}

function updateBinding(index: number, patch: Partial<DrawingEventBinding>) {
  const next = bindings()
  next[index] = { ...next[index], ...patch }
  if (patch.event !== 'TIMER') delete next[index].intervalMillis
  if (patch.event !== 'POINTER_HOLD') delete next[index].reactionMillis
  if (
    !['CLICK', 'DOUBLE_CLICK', 'POINTER_DOWN', 'POINTER_UP', 'POINTER_HOLD'].includes(
      next[index].event
    )
  ) {
    delete next[index].equivalentKey
  }
  if (patch.event === 'POINTER_HOLD') {
    next[index].reactionMillis = next[index].reactionMillis ?? 500
  }
  if (patch.event === 'TIMER') {
    next[index].intervalMillis =
      next.find((item, current) => current !== index && item.event === 'TIMER')?.intervalMillis ??
      next[index].intervalMillis ??
      1000
  }
  commit(next)
}

function removeBinding(index: number) {
  resetValueDrafts()
  commit(bindings().filter((_, current) => current !== index))
}

function emptyAction(type: ScadaActionType = 'SHOW_MESSAGE'): ScadaAction {
  if (type === 'DELAY') return { type, delayMillis: 1000 }
  if (type === 'SHOW_MESSAGE') return { type, message: '' }
  if (type === 'SHOW_DIALOG') return { type, title: '', message: '' }
  return { type }
}

function addAction(bindingIndex: number) {
  const next = bindings()
  next[bindingIndex].actions.push(emptyAction())
  commit(next)
}

function updateAction(bindingIndex: number, actionIndex: number, patch: Partial<ScadaAction>) {
  const next = bindings()
  next[bindingIndex].actions[actionIndex] = {
    ...next[bindingIndex].actions[actionIndex],
    ...patch
  }
  commit(next)
}

function changeActionType(bindingIndex: number, actionIndex: number, type: string) {
  resetValueDrafts()
  const next = bindings()
  next[bindingIndex].actions[actionIndex] = emptyAction(type as ScadaActionType)
  commit(next)
}

function removeAction(bindingIndex: number, actionIndex: number) {
  resetValueDrafts()
  const next = bindings()
  next[bindingIndex].actions.splice(actionIndex, 1)
  commit(next)
}

function text(event: Event) {
  return (event.target as HTMLInputElement).value
}

function number(event: Event) {
  return Number((event.target as HTMLInputElement).value)
}
</script>

<template>
  <section class="event-bindings">
    <div class="event-bindings__heading">
      <strong>{{ t('eventBindings') }}</strong>
      <button type="button" :disabled="!editing" @click="addBinding">
        {{ t('addEvent') }}
      </button>
    </div>
    <p
      v-if="!node.eventBindings?.length"
      class="event-bindings__empty"
      :title="t('noEventBindings')"
    >
      {{ t('noEventBindingsShort') }}
    </p>
    <article
      v-for="(binding, bindingIndex) in node.eventBindings ?? []"
      :key="bindingIndex"
      class="event-binding"
    >
      <div class="event-binding__row">
        <select
          :value="binding.event"
          :disabled="!editing"
          :aria-label="t('eventType')"
          @change="
            updateBinding(bindingIndex, {
              event: text($event) as DrawingEventBinding['event']
            })
          "
        >
          <option v-for="eventType in CANVAS_EVENT_TYPES" :key="eventType" :value="eventType">
            {{ t('events.' + eventType) }}
          </option>
        </select>
        <button
          type="button"
          class="danger"
          :disabled="!editing"
          @click="removeBinding(bindingIndex)"
        >
          {{ t('removeEvent') }}
        </button>
      </div>
      <label v-if="binding.event === 'TIMER'" class="event-binding__row">
        {{ t('eventInterval') }}
        <input
          type="number"
          min="100"
          max="86400000"
          step="100"
          :value="binding.intervalMillis ?? 1000"
          :disabled="!editing"
          @change="
            commit(
              bindings().map((item) =>
                item.event === 'TIMER' ? { ...item, intervalMillis: number($event) } : item
              )
            )
          "
        />
      </label>
      <label v-if="binding.event === 'POINTER_HOLD'" class="event-binding__row">
        {{ t('reactionMillis') }}
        <input
          type="number"
          min="0"
          max="9999"
          step="1"
          :value="binding.reactionMillis ?? 500"
          :disabled="!editing"
          @change="updateBinding(bindingIndex, { reactionMillis: number($event) })"
        />
      </label>
      <label
        v-if="
          ['CLICK', 'DOUBLE_CLICK', 'POINTER_DOWN', 'POINTER_UP', 'POINTER_HOLD'].includes(
            binding.event
          )
        "
        class="event-binding__row"
      >
        {{ t('equivalentKey') }}
        <input
          :value="binding.equivalentKey ?? ''"
          :disabled="!editing"
          :placeholder="t('equivalentKeyPlaceholder')"
          @change="updateBinding(bindingIndex, { equivalentKey: text($event) || undefined })"
        />
      </label>
      <div v-for="(action, actionIndex) in binding.actions" :key="actionIndex" class="event-action">
        <select
          :value="action.type"
          :disabled="!editing"
          :aria-label="t('actionType')"
          @change="changeActionType(bindingIndex, actionIndex, text($event))"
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
          @change="updateAction(bindingIndex, actionIndex, { message: text($event) })"
        />
        <div v-else-if="action.type === 'SHOW_DIALOG'" class="event-action__dialog">
          <input
            :value="action.title ?? ''"
            :disabled="!editing"
            :placeholder="t('actionDialogTitle')"
            @change="updateAction(bindingIndex, actionIndex, { title: text($event) })"
          />
          <textarea
            :value="action.message ?? ''"
            :disabled="!editing"
            :placeholder="t('actionMessage')"
            @change="updateAction(bindingIndex, actionIndex, { message: text($event) })"
          />
        </div>
        <input
          v-else-if="action.type === 'RUN_FLOW'"
          :value="action.flowKey ?? ''"
          :disabled="!editing"
          :placeholder="t('actionFlow')"
          @change="updateAction(bindingIndex, actionIndex, { flowKey: text($event) })"
        />
        <input
          v-else-if="action.type === 'RUN_SCRIPT'"
          :value="action.scriptCode ?? ''"
          :disabled="!editing"
          :placeholder="t('actionScript')"
          @change="updateAction(bindingIndex, actionIndex, { scriptCode: text($event) })"
        />
        <input
          v-else-if="action.type === 'OPEN_SCREEN'"
          :value="action.screenKey ?? ''"
          :disabled="!editing"
          :placeholder="t('actionScreen')"
          @change="updateAction(bindingIndex, actionIndex, { screenKey: text($event) })"
        />
        <input
          v-else-if="action.type === 'DELAY'"
          type="number"
          min="0"
          max="86400000"
          :value="action.delayMillis ?? 0"
          :disabled="!editing"
          :placeholder="t('actionDelay')"
          @change="
            updateAction(bindingIndex, actionIndex, {
              delayMillis: number($event)
            })
          "
        />
        <input
          v-else
          :value="action.target ?? ''"
          :disabled="!editing"
          :placeholder="targetPlaceholder(action.type)"
          @change="updateAction(bindingIndex, actionIndex, { target: text($event) })"
        />
        <label v-if="hasValue(action.type)" class="event-action__value">
          {{ t('actionValue') }}
          <textarea
            :value="actionValue(action, `${bindingIndex}:${actionIndex}`)"
            :disabled="!editing"
            :placeholder="
              t('actionValuePlaceholder', { objectExample: JSON.stringify({ key: 'value' }) })
            "
            :aria-label="t('actionValue')"
            :aria-invalid="valueErrors[`${bindingIndex}:${actionIndex}`] || false"
            @change="updateValue(bindingIndex, actionIndex, $event)"
          />
          <span v-if="valueErrors[`${bindingIndex}:${actionIndex}`]" role="alert">
            {{ t('actionValueInvalid') }}
          </span>
        </label>
        <button
          type="button"
          class="danger event-action__remove"
          :disabled="!editing"
          @click="removeAction(bindingIndex, actionIndex)"
        >
          {{ t('removeAction') }}
        </button>
      </div>
      <button type="button" :disabled="!editing" @click="addAction(bindingIndex)">
        {{ t('addAction') }}
      </button>
    </article>
  </section>
</template>

<style scoped>
.event-action__dialog,
.event-action__value {
  display: grid;
  grid-column: 1 / -1;
  gap: 4px;
  min-width: 0;
}
.event-action__remove {
  grid-column: 3;
  grid-row: 1;
}
.event-action__dialog {
  display: grid;
  gap: 4px;
}
.event-action__dialog textarea,
.event-action__value textarea {
  width: 100%;
  min-height: 64px;
  box-sizing: border-box;
  resize: vertical;
  font: inherit;
}
.event-action__value [role='alert'] {
  color: var(--el-color-danger);
}
</style>
