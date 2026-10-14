<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { SCADA_EVENT_TYPES } from '../../../../canvas-kernel/ui/src/events/event-map.mjs'
import type { ScadaAction } from '../../../../canvas-kernel/ui/src/plugin/types.d.mts'
import { SCADA_ACTION_TYPES, type DrawingEventBinding } from './events.mjs'
import { graphicsMessages } from './messages'
import type { DrawingNode } from './scene.mjs'

const props = defineProps<{
  node: DrawingNode
  editing: boolean
  update: (patch: Partial<DrawingNode>) => void
}>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

function bindings() {
  return structuredClone(props.node.eventBindings ?? [])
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
  if (patch.event === 'TIMER') {
    next[index].intervalMillis =
      next.find((item, current) => current !== index && item.event === 'TIMER')?.intervalMillis ??
      next[index].intervalMillis ??
      1000
  }
  commit(next)
}

function removeBinding(index: number) {
  commit(bindings().filter((_, current) => current !== index))
}

function emptyAction(type = 'SHOW_MESSAGE'): ScadaAction {
  if (type === 'DELAY') return { type, delayMillis: 1000 }
  if (type === 'SHOW_MESSAGE') return { type, message: '' }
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
  const next = bindings()
  next[bindingIndex].actions[actionIndex] = emptyAction(type)
  commit(next)
}

function removeAction(bindingIndex: number, actionIndex: number) {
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
    <p v-if="!node.eventBindings?.length" class="event-bindings__empty">
      {{ t('noEventBindings') }}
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
          <option v-for="eventType in SCADA_EVENT_TYPES" :key="eventType" :value="eventType">
            {{ t('events.' + eventType) }}
          </option>
        </select>
        <button
          type="button"
          class="danger"
          :disabled="!editing"
          @click="removeBinding(bindingIndex)"
        >
          {{ t('remove') }}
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
        <input
          v-else-if="action.type === 'RUN_FLOW'"
          :value="action.flowKey ?? ''"
          :disabled="!editing"
          :placeholder="t('actionFlow')"
          @change="updateAction(bindingIndex, actionIndex, { flowKey: text($event) })"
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
        <button
          type="button"
          class="danger event-action__remove"
          :disabled="!editing"
          @click="removeAction(bindingIndex, actionIndex)"
        >
          {{ t('remove') }}
        </button>
      </div>
      <button type="button" :disabled="!editing" @click="addAction(bindingIndex)">
        {{ t('addAction') }}
      </button>
    </article>
  </section>
</template>
