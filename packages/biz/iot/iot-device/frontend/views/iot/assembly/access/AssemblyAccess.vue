<!--
  接入：一个实例，一条现场连接，一套点位。
  左侧是本体的组件实例列表，右侧只显示当前实例的连接与点位——
  不再按「连接 / 点位」两个工序拆页签，组件再多也只是多一行实例。
-->
<template>
    <div v-if="config" class="access-panel">
        <div class="heading">
            <p class="intro">{{ t('iotAssembly.accessIntro') }}</p>
            <el-button v-if="!setup.visible.value" type="primary" plain
                :disabled="!context.drivers.value.length || !unboundCount" @click="setup.open()">{{
                    t('iotAssembly.addConnection') }}</el-button>
        </div>
        <ConnectionWizard v-if="setup.visible.value" :slots="setup.slots.value" :drivers="context.drivers.value"
            :existing="setup.existing.value" :stage="setup.stage.value" @configure="setup.configure"
            @cancel="setup.close">
            <template #verification="{ driver, slot }">
                <ConnectionVerification :driver="driver" :dirty="context.dirty.value" :busy="setup.reading.value"
                    :samples="setup.samples.value" :error="setup.error.value" @read="setup.read(slot)" />
            </template>
        </ConnectionWizard>
        <div v-else class="access-body">
            <AccessInstanceList :model-value="activeSlot" :slots="slotViews" :label="t('iotAssembly.accessIntro')"
                @update:model-value="selectSlot" />
            <div class="access-detail">
                <template v-if="current">
                    <AccessConnectionCard :connection="currentConnection" :connections="config.connections"
                        :drivers="context.drivers.value" :protocol="current.protocol" @bind="bindConnection"
                        @update="updateConnection" @remove="removeConnection" />
                    <el-alert v-if="current.protocol && !currentConnection" type="info" :closable="false"
                        :title="t('iotAssembly.pointsNeedConnection')" />
                    <template v-else-if="currentConnection">
                        <ModbusMappingTable v-if="modbus" ref="pointsRef" :properties="instanceProperties"
                            :connections="[currentConnection]" :drivers="context.drivers.value" :owns="owns"
                            :fixed-connection-id="currentConnection.id" :model-value="config.properties"
                            @update:model-value="config.properties = $event" />
                        <GenericPoints v-else :context="context" :properties="instanceProperties"
                            :connections="[currentConnection]" :owns="owns"
                            :fixed-connection-id="currentConnection.id" />
                    </template>
                    <p v-else-if="!instanceProperties.length" class="empty">
                        {{ t('iotAssembly.instanceEmptyPoints') }}
                    </p>
                </template>
                <AccessOrphanPoints v-if="orphans.length" :points="orphans" @remove="removeOrphan" />
            </div>
        </div>
        <!-- 上报接入（MQTT / HTTP / 厂商网关）与轮询连接共用同一套装配保存，不单独占页签。 -->
        <details v-if="!setup.visible.value" class="reporting" :open="reportingOpen" @toggle="onReportingToggle">
            <summary>{{ t('iotAssembly.reportingConnections') }}</summary>
            <ProtocolIngestionPanel ref="ingestionRef" :owner="context.owner" />
        </details>
    </div>
</template>
<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ProtocolIngestionPanel } from '../../ingestion/public.ts'
import { invalidConnection } from '../connection/connectionValidation.mjs'
import ConnectionWizard from '../connection/ConnectionWizard.vue'
import ModbusMappingTable from '../modbus/ModbusMappingTable.vue'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import AccessConnectionCard from './AccessConnectionCard.vue'
import AccessInstanceList from './AccessInstanceList.vue'
import AccessOrphanPoints from './AccessOrphanPoints.vue'
import ConnectionVerification from './ConnectionVerification.vue'
import GenericPoints from './GenericPoints.vue'
import { useAccessInstances } from './useAccessInstances.ts'
import { useConnectionSetup } from './useConnectionSetup.ts'

const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const {
    config,
    slots,
    activeSlot,
    current,
    owns,
    unboundCount,
    currentConnection,
    orphans,
    connectionOf,
    selectSlot,
    bindConnection,
    updateConnection,
    sharedCount,
    removeConnectionById,
    removeOrphan
} = useAccessInstances(props.context.configuration)
const setup = useConnectionSetup(props.context)
const pointsRef = ref<{ validate: () => boolean; dirty: boolean }>()
const ingestionRef = ref<{
    dirty: boolean
    validate: () => boolean
    save: () => Promise<boolean>
    load: () => Promise<void>
}>()
/** 上报接入默认折叠；校验失败时必须展开，否则「标红字段」藏在不可见区域。 */
const reportingOpen = ref(false)
function onReportingToggle(event: Event) {
    reportingOpen.value = (event.target as HTMLDetailsElement).open
}
/** 实例列表带上已绑连接名，一眼看出哪台还没接入。 */
const slotViews = computed(() =>
    slots.value.map((item) => ({
        slot: item.slot,
        title: item.title,
        subtitle: item.subtitle,
        connectionId: item.connectionId,
        connectionName: connectionOf(item.connectionId)?.name
    }))
)
/** 当前实例物模型里的属性（键已带实例前缀）。 */
const instanceProperties = computed(() =>
    props.context.affordances.value.filter((item) => item.kind === 'PROPERTY' && owns.value(item.key))
)
const modbus = computed(
    () =>
        !!currentConnection.value &&
        currentConnection.value.protocolCode.startsWith('modbus-')
)

async function removeConnection() {
    const target = currentConnection.value
    if (!target) return
    const shared = sharedCount(target.id)
    try {
        await ElMessageBox.confirm(
            shared > 1
                ? t('iotAssembly.removeSharedConnectionConfirm', { name: target.name, count: shared })
                : t('iotAssembly.removeConnectionConfirm', { name: target.name }),
            t('iotAssembly.removeConnection')
        )
    } catch {
        return
    }
    removeConnectionById(target)
}

defineExpose({
    dirty: computed(
        () => setup.dirty.value || !!pointsRef.value?.dirty || !!ingestionRef.value?.dirty
    ),
    validate: () => {
        if (setup.visible.value && setup.stage.value === 'configure') {
            ElMessage.error(t('iotAssembly.invalidEndpoint'))
            return false
        }
        if (invalidConnection(config.value.connections)) {
            ElMessage.error(t('iotAssembly.invalidEndpoint'))
            return false
        }
        if (ingestionRef.value?.dirty) {
            reportingOpen.value = true
            if (!ingestionRef.value.validate()) return false
        }
        return pointsRef.value?.validate() ?? true
    },
    save: async () => {
        if (ingestionRef.value?.dirty && !(await ingestionRef.value.save())) return false
        setup.saved()
        return true
    },
    load: async () => {
        setup.reset()
        await ingestionRef.value?.load()
    }
})
</script>
<style scoped>
.access-panel {
    display: grid;
    gap: 16px;
}

.heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.intro {
    margin: 0;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}

.access-body {
    display: grid;
    grid-template-columns: 200px minmax(0, 1fr);
    gap: 20px;
    align-items: start;
}

.access-detail {
    display: grid;
    gap: 16px;
    min-width: 0;
}

.empty {
    margin: 0;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}

.reporting {
    border-top: 1px solid var(--el-border-color-lighter);
    padding-top: 12px;
}

.reporting summary {
    margin-bottom: 16px;
}

summary {
    cursor: pointer;
    margin-bottom: 12px;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}

@media (max-width: 900px) {
    .access-body {
        grid-template-columns: 1fr;
    }
}
</style>
