<template>
    <div v-if="config" class="points-panel">
        <div class="heading"><strong>{{ t('iotAssembly.propertyPoints') }}</strong><span class="hint">{{
            t('iotAssembly.propertyPointsHint') }}</span></div>
        <template v-if="unmapped.length">
            <el-alert :title="t('iotAssembly.unmappedHint')" type="warning" :closable="false" />
            <el-table :data="unmapped" border>
                <el-table-column prop="key" :label="t('iotAssembly.originalKey')" />
                <el-table-column :label="t('iotAssembly.mapTo')"><template #default="{ row }"><el-select
                            :model-value="undefined" filterable :aria-label="t('iotAssembly.mapTo')"
                            @change="remap(row, $event)"><el-option
                                v-for="property in properties.filter((p) => !binding(p.key))" :key="property.key"
                                :value="property.key" :label="property.key" /></el-select></template></el-table-column>
                <el-table-column :label="t('iotAssembly.operation')" width="120"><template #default="{ row }"><el-button
                            link type="danger" @click="removeBinding(row)">{{
                                t('iotAssembly.removeBinding')
                            }}</el-button></template></el-table-column>
            </el-table>
        </template>
        <el-table :data="properties" border>
            <el-table-column :label="t('iotAssembly.property')" min-width="180"><template #default="{ row }">
                    <div>{{ row.title }}</div><small>{{ row.key }}</small>
                </template></el-table-column>
            <el-table-column v-if="!fixedConnectionId" :label="t('iotAssembly.connection')" min-width="170"><template
                    #default="{ row }"><el-select :model-value="binding(row.key)?.connectionId" clearable
                        :aria-label="`${row.title} · ${t('iotAssembly.connection')}`"
                        @update:model-value="bind(row.key, $event)"><el-option v-for="c in connections" :key="c.id"
                            :label="c.name" :value="c.id!" /></el-select></template></el-table-column>
            <el-table-column :label="t('iotAssembly.readAddress')" min-width="240"><template #default="{ row }">
                    <ProtocolAddressInput :model-value="binding(row.key)?.readAddress"
                        :connection="pointConnection(row.key) || fixedConnection" :disabled="row.schema.writeOnly"
                        :placeholder="pointExample(row.key)" :property-title="row.title" :schema="row.schema"
                        :label="t('iotAssembly.readAddress')"
                        @update:model-value="setAddress(row.key, 'read', $event)" />
                </template></el-table-column>
            <el-table-column :label="t('iotAssembly.writeAddress')" min-width="240"><template #default="{ row }">
                    <ProtocolAddressInput :model-value="binding(row.key)?.writeAddress"
                        :connection="pointConnection(row.key) || fixedConnection" :disabled="row.schema.readOnly"
                        :placeholder="row.schema.readOnly ? t('iotAssembly.readOnlyProperty') : t('iotAssembly.writeDisabledHint')"
                        :property-title="row.title" :schema="row.schema" :label="t('iotAssembly.writeAddress')" writable
                        @update:model-value="setAddress(row.key, 'write', $event)" />
                </template></el-table-column>
            <PropertyConversionColumns :get-binding="binding" :dict-types="dictTypes" />
        </el-table>
    </div>
</template>
<script setup lang="ts">
import { useDictStore } from '@zjarlin/system-dict-ui/dict'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import PropertyConversionColumns from '../modbus/PropertyConversionColumns.vue'
import ProtocolAddressInput from '../modbus/ProtocolAddressInput.vue'
import type { Affordance, ConnectionConfiguration, PropertyConfiguration } from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'

/**
 * 属性点位表。默认渲染整台设备的点位；接入页按实例传入 `properties` 与
 * `fixedConnectionId`，此时每个实例只看到自己的属性，也不需要再选连接。
 */
const props = defineProps<{
    context: AssemblyContext
    /** 只展示这些属性；缺省为整台设备物模型的属性。 */
    properties?: Affordance[]
    /** 可选的连接；缺省为装配里的全部连接。 */
    connections?: ConnectionConfiguration[]
    /** 归属判定：只有返回 true 的无主点位才算「需要重新映射」。 */
    owns?: (key: string) => boolean
    /** 实例已绑定唯一连接时，点位不再单独选连接。 */
    fixedConnectionId?: string
}>()
const { t } = useI18n()
const config = computed(() => props.context.configuration.value!)
const properties = computed(
    () => props.properties ?? props.context.affordances.value.filter((p) => p.kind === 'PROPERTY')
)
const connections = computed(() => props.connections ?? config.value.connections)
const fixedConnection = computed(() =>
    props.fixedConnectionId
        ? config.value.connections.find((item) => item.id === props.fixedConnectionId)
        : undefined
)
const owns = (key: string) => (props.owns ? props.owns(key) : true)
const unmapped = computed(() =>
    config.value.properties.filter(
        (point) => owns(point.key) && !properties.value.some((model) => model.key === point.key)
    )
)
const driver = (connection: ConnectionConfiguration) =>
    props.context.drivers.value.find((d) => d.driverId === connection.driverId)
const binding = (key: string) => config.value.properties.find((p) => p.key === key)
const dictTypes = computed(() => Object.keys(useDictStore().getDictMap || {}).sort())
const pointConnection = (key: string) =>
    config.value.connections.find((c) => c.id === binding(key)?.connectionId)
const pointExample = (key: string) => {
    const connection = pointConnection(key) || fixedConnection.value
    return connection ? driver(connection)?.addressExample : ''
}

/** 唯一入口：实例已绑连接时，编辑地址即建立映射。 */
function setAddress(key: string, kind: 'read' | 'write', value: string | undefined) {
    const connectionId = props.fixedConnectionId || binding(key)?.connectionId
    if (!connectionId) return
    const existing = binding(key)
    const next = existing || createBinding(key, connectionId)
    next[kind === 'read' ? 'readAddress' : 'writeAddress'] = value
    // 两个地址都为空等于没有映射，清掉以免留下空绑定。
    if (!next.readAddress && !next.writeAddress) removeBinding(next)
}

function createBinding(key: string, connectionId: string) {
    const created: PropertyConfiguration = {
        id: props.context.view.value?.interactions.find(
            (i) => i.kind === 'PROPERTY' && i.key === key
        )?.id,
        key,
        connectionId,
        scale: 1,
        offset: 0,
        quadratic: 0
    }
    config.value.properties.push(created)
    return created
}

function bind(key: string, connectionId: string) {
    const existing = binding(key)
    if (!connectionId) {
        if (existing) removeBinding(existing)
        return
    }
    if (existing) existing.connectionId = connectionId
    else createBinding(key, connectionId)
}

function removeBinding(point: PropertyConfiguration) {
    config.value.properties = config.value.properties.filter((p) => p !== point)
}

function remap(point: PropertyConfiguration, key: string) {
    point.key = key
}
</script>
<style scoped>
.points-panel {
    display: grid;
    gap: 16px;
    min-width: 0;
}

.heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.hint,
small {
    color: var(--el-text-color-secondary);
}
</style>
