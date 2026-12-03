<script setup lang="ts">
import {
    DRAWING_CAPABILITIES,
    capabilityPatch,
    type CapabilityObject,
    type DrawingCapability
} from '@scada-kernel/graphics/capabilities.mjs'
import { ElButton } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'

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
            <ElButton class="capability-name" @click="emit('open', capability.tab)">
                {{ t('capabilities.' + capability.id) }}
                <small>{{
                    t(capability.active(object) ? 'capabilities.added' : 'capabilities.available')
                }}</small>
            </ElButton>
            <ElButton :type="capability.active(object) ? 'danger' : 'primary'" :plain="capability.active(object)"
                :aria-label="t(capability.active(object) ? 'capabilities.remove' : 'capabilities.add') +
                    t('capabilities.' + capability.id)
                    " :disabled="!editing || (capability.id === 'motion' && !object.binding && !capability.active(object))
                    " :aria-pressed="capability.active(object)" @click="toggle(capability)">
                {{ t(capability.active(object) ? 'capabilities.remove' : 'capabilities.add') }}
            </ElButton>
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
    min-width: 0;
}

/* el-button 默认 `margin-left: 12px`，网格里会把第一列顶出边；间距交给 flex gap。 */
.capability-row > .el-button {
    margin-left: 0;
}

/* 「可组合属性」这一侧是整行可点的入口，文字靠左、状态靠右。 */
.capability-row > .capability-name {
    flex: 1 1 auto;
    min-width: 0;
    justify-content: space-between;
    text-align: left;
}

.capability-name small {
    color: var(--scada-text-dim);
    font-size: 11px;
}
</style>
