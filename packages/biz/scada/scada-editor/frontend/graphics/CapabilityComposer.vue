<script setup lang="ts">
import {
    DRAWING_CAPABILITIES,
    capabilityPatch,
    type CapabilityObject,
    type DrawingCapability
} from '@scada-kernel/graphics/capabilities.mjs';
import { useI18n } from 'vue-i18n';
import { graphicsMessages } from './messages';
const props = defineProps<{ object: CapabilityObject; editing: boolean }>()
const emit = defineEmits<{ patch: [patch: Partial<CapabilityObject>]; open: [tab: string] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })
function toggle(capability: DrawingCapability) {
    const enabled = !capability.active(props.object)
    emit('patch', capabilityPatch(props.object, capability.id, enabled))
    if (enabled) emit('open', capability.tab)
}
</script>

<template>
    <section class="capability-composer" :aria-label="t('capabilities.title')">
        <p>{{ t('capabilities.hint') }}</p>
        <div v-for="capability in DRAWING_CAPABILITIES" :key="capability.id" class="capability-row">
            <button type="button" class="capability-name" @click="emit('open', capability.tab)">
                {{ t('capabilities.' + capability.id) }}
                <small>{{
                    t(capability.active(object) ? 'capabilities.added' : 'capabilities.available')
                    }}</small>
            </button>
            <button type="button" :aria-label="t(capability.active(object) ? 'capabilities.remove' : 'capabilities.add') +
                t('capabilities.' + capability.id)
                " :disabled="!editing || (capability.id === 'motion' && !object.binding && !capability.active(object))
            " :aria-pressed="capability.active(object)" @click="toggle(capability)">
                {{ t(capability.active(object) ? 'capabilities.remove' : 'capabilities.add') }}
            </button>
        </div>
        <p v-if="!object.binding">{{ t('shapes.motionNeedsBinding') }}</p>
    </section>
</template>

<style scoped>
.capability-composer {
    display: grid;
    gap: 8px;
}

.capability-composer p {
    margin: 0;
    color: var(--scada-text-dim);
    font-size: 12px;
}

.capability-row {
    display: flex;
    align-items: center;
    gap: 8px;
}

.capability-name {
    flex: 1;
    display: flex;
    justify-content: space-between;
    align-items: center;
}

.capability-name small {
    color: var(--scada-text-dim);
    font-size: 11px;
}
</style>
