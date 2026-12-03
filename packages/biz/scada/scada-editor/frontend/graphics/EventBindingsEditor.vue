<script setup lang="ts">
import type { DrawingEventBinding } from '@scada-kernel/graphics/events.mjs'
import type { DrawingNode, DrawingShape } from '@scada-kernel/graphics/scene.mjs'
import type { ScadaAction } from '@scada-kernel/types/scada.ts'
import { ElButton } from 'element-plus'
import { toRaw } from 'vue'
import { useI18n } from 'vue-i18n'
import EventBindingRow from './EventBindingRow.vue'
import { graphicsMessages } from './messages.ts'
import type { ScadaAssetChoice } from './types.ts'

const props = withDefaults(
    defineProps<{
        node: DrawingNode | DrawingShape
        editing: boolean
        update: (patch: { eventBindings: DrawingEventBinding[] }) => void
        /** 接口资产：HTTP 动作可引用 Postman 式配方，而不是在节点里散落 URL。 */
        apiAssets?: ScadaAssetChoice[]
        /** 画面 / 流程 / 脚本资产：三个动作的标识都由宿主注入候选，作者不必猜。 */
        screens: ScadaAssetChoice[]
        flows: ScadaAssetChoice[]
        scripts: ScadaAssetChoice[]
    }>(),
    { apiAssets: () => [] }
)
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

function bindings() {
    return structuredClone(toRaw(props.node.eventBindings ?? []))
}

function commit(next: DrawingEventBinding[]) {
    props.update({ eventBindings: next })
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
    commit(bindings().filter((_, current) => current !== index))
}

function updateActions(index: number, actions: ScadaAction[]) {
    const next = bindings()
    next[index].actions = actions
    commit(next)
}
</script>

<template>
    <section class="event-bindings">
        <div class="event-bindings__heading">
            <strong>{{ t('eventBindings') }}</strong>
            <ElButton size="small" type="primary" :disabled="!editing" @click="addBinding">
                {{ t('addEvent') }}
            </ElButton>
        </div>
        <p v-if="!node.eventBindings?.length" class="event-bindings__empty" :title="t('noEventBindings')">
            {{ t('noEventBindingsShort') }}
        </p>
        <EventBindingRow v-for="(binding, bindingIndex) in node.eventBindings ?? []" :key="node.id + ':' + bindingIndex"
            :binding="binding" :editing="editing" :api-assets="apiAssets" :screens="screens" :flows="flows"
            :scripts="scripts" @update="updateBinding(bindingIndex, $event)"
            @actions="updateActions(bindingIndex, $event)" @remove="removeBinding(bindingIndex)" />
    </section>
</template>
