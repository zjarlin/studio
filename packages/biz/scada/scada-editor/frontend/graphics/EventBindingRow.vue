<script setup lang="ts">
import type { DrawingEventBinding } from '@scada-kernel/graphics/events.mjs'
import type { ScadaAction, ScadaActionType } from '@scada-kernel/types/scada.ts'
import { CANVAS_EVENT_TYPES } from '@zjarlin/canvas-kernel/events/event-map'
import { ElButton, ElOption, ElSelect } from 'element-plus'
import { useI18n } from 'vue-i18n'
import EventActionEditor from './EventActionEditor.vue'
import { graphicsMessages } from './messages.ts'
import PanelInput from './PanelInput.vue'
import type { ScadaAssetChoice } from './types.ts'

const props = withDefaults(
    defineProps<{
        binding: DrawingEventBinding
        editing: boolean
        apiAssets?: ScadaAssetChoice[]
        screens: ScadaAssetChoice[]
        flows: ScadaAssetChoice[]
        scripts: ScadaAssetChoice[]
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
    if (type === 'HTTP_REQUEST') return { type, target: '' }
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

function changeEvent(value: string | number | boolean | undefined) {
    if (typeof value === 'string') emit('update', { event: value as DrawingEventBinding['event'] })
}
</script>

<template>
    <article class="event-binding">
        <div class="event-binding__row">
            <ElSelect class="event-binding__event" size="small" :model-value="binding.event" :disabled="!editing"
                :aria-label="t('eventType')" popper-class="scada-select-popper" @change="changeEvent">
                <ElOption v-for="eventType in CANVAS_EVENT_TYPES" :key="eventType" :value="eventType"
                    :label="t('events.' + eventType)" />
            </ElSelect>
            <ElButton size="small" type="danger" plain :disabled="!editing" @click="emit('remove')">
                {{ t('removeEvent') }}
            </ElButton>
        </div>
        <label v-if="binding.event === 'TIMER'" class="event-binding__row">
            {{ t('eventInterval') }}
            <PanelInput type="number" :min="100" :max="86400000" :step="100"
                :model-value="String(binding.intervalMillis ?? 1000)" :disabled="!editing"
                @change="(value: string) => emit('update', { intervalMillis: Number(value) })" />
        </label>
        <label v-if="binding.event === 'POINTER_HOLD'" class="event-binding__row">
            {{ t('reactionMillis') }}
            <PanelInput type="number" :min="0" :max="9999" :step="1"
                :model-value="String(binding.reactionMillis ?? 500)" :disabled="!editing"
                @change="(value: string) => emit('update', { reactionMillis: Number(value) })" />
        </label>
        <label v-if="
            ['CLICK', 'DOUBLE_CLICK', 'POINTER_DOWN', 'POINTER_UP', 'POINTER_HOLD'].includes(
                binding.event
            )
        " class="event-binding__row">
            {{ t('equivalentKey') }}
            <PanelInput :model-value="binding.equivalentKey ?? ''" :disabled="!editing"
                :placeholder="t('equivalentKeyPlaceholder')"
                @change="(value: string) => emit('update', { equivalentKey: value || undefined })" />
        </label>
        <EventActionEditor v-for="(action, actionIndex) in binding.actions" :key="actionIndex" :action="action"
            :api-assets="apiAssets" :screens="screens" :flows="flows" :scripts="scripts" :editing="editing"
            @update="updateAction(actionIndex, $event)" @change-type="changeActionType(actionIndex, $event)"
            @remove="removeAction(actionIndex)" />
        <ElButton size="small" :disabled="!editing" @click="addAction">
            {{ t('addAction') }}
        </ElButton>
    </article>
</template>

<style scoped src="./event-bindings.css"></style>
