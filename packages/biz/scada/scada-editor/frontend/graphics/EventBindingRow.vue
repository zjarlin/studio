<script setup lang="ts">
import type { DrawingEventBinding } from '@scada-kernel/graphics/events.mjs'
import type { ScadaAction, ScadaActionType } from '@scada-kernel/types/scada.ts'
import { CANVAS_EVENT_TYPES } from '@studio/common/components/canvas-kernel/frontend/events/event-map.mjs'
import { useI18n } from 'vue-i18n'
import EventActionEditor from './EventActionEditor.vue'
import { graphicsMessages } from './messages.ts'

const props = withDefaults(
    defineProps<{
        binding: DrawingEventBinding
        editing: boolean
        apiAssets?: { code: string; name: string }[]
    }>(),
    { apiAssets: () => [] }
)
const emit = defineEmits<{
    update: [patch: Partial<DrawingEventBinding>]
    actions: [actions: ScadaAction[]]
    remove: []
}>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

function emptyAction(type: ScadaActionType = 'SHOW_MESSAGE'): ScadaAction {
    if (type === 'DELAY') return { type, delayMillis: 1000 }
    if (type === 'SET_STATE') return { type, stateKey: '', operator: 'toggle' }
    if (type === 'SHOW_MESSAGE') return { type, message: '' }
    if (type === 'SHOW_DIALOG') return { type, title: '', message: '' }
    return { type }
}

function addAction() {
    emit('actions', [...props.binding.actions, emptyAction()])
}

function updateAction(actionIndex: number, patch: Partial<ScadaAction>) {
    const action = { ...props.binding.actions[actionIndex], ...patch } as Record<string, unknown>
    // 切换地址来源时把字段删干净，避免 undefined 又被持久化成半套配置。
    for (const key of Object.keys(action)) {
        if (action[key] === undefined) delete action[key]
    }
    emit(
        'actions',
        props.binding.actions.map((item, current) =>
            current === actionIndex ? (action as unknown as ScadaAction) : item
        )
    )
}

function changeActionType(actionIndex: number, type: ScadaActionType) {
    emit(
        'actions',
        props.binding.actions.map((item, current) => (current === actionIndex ? emptyAction(type) : item))
    )
}

function removeAction(actionIndex: number) {
    emit(
        'actions',
        props.binding.actions.filter((_, current) => current !== actionIndex)
    )
}

function text(event: Event) {
    return (event.target as HTMLInputElement).value
}

function number(event: Event) {
    return Number((event.target as HTMLInputElement).value)
}
</script>

<template>
    <article class="event-binding">
        <div class="event-binding__row">
            <select :value="binding.event" :disabled="!editing" :aria-label="t('eventType')" @change="
                emit('update', {
                    event: text($event) as DrawingEventBinding['event']
                })
                ">
                <option v-for="eventType in CANVAS_EVENT_TYPES" :key="eventType" :value="eventType">
                    {{ t('events.' + eventType) }}
                </option>
            </select>
            <button type="button" class="danger" :disabled="!editing" @click="emit('remove')">
                {{ t('removeEvent') }}
            </button>
        </div>
        <label v-if="binding.event === 'TIMER'" class="event-binding__row">
            {{ t('eventInterval') }}
            <input type="number" min="100" max="86400000" step="100" :value="binding.intervalMillis ?? 1000"
                :disabled="!editing" @change="emit('update', { intervalMillis: number($event) })" />
        </label>
        <label v-if="binding.event === 'POINTER_HOLD'" class="event-binding__row">
            {{ t('reactionMillis') }}
            <input type="number" min="0" max="9999" step="1" :value="binding.reactionMillis ?? 500" :disabled="!editing"
                @change="emit('update', { reactionMillis: number($event) })" />
        </label>
        <label v-if="
            ['CLICK', 'DOUBLE_CLICK', 'POINTER_DOWN', 'POINTER_UP', 'POINTER_HOLD'].includes(
                binding.event
            )
        " class="event-binding__row">
            {{ t('equivalentKey') }}
            <input :value="binding.equivalentKey ?? ''" :disabled="!editing"
                :placeholder="t('equivalentKeyPlaceholder')"
                @change="emit('update', { equivalentKey: text($event) || undefined })" />
        </label>
        <EventActionEditor v-for="(action, actionIndex) in binding.actions" :key="actionIndex" :action="action"
            :api-assets="apiAssets" :editing="editing" @update="updateAction(actionIndex, $event)"
            @change-type="changeActionType(actionIndex, $event)" @remove="removeAction(actionIndex)" />
        <button type="button" :disabled="!editing" @click="addAction">
            {{ t('addAction') }}
        </button>
    </article>
</template>
