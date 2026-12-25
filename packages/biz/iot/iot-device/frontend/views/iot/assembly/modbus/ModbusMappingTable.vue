<template>
    <section class="mapping-panel">
        <header>
            <strong>{{ t('iotAssembly.registerMapping') }}</strong>
            <div class="controls">
                <label>{{ t('iotAssembly.addressDialect') }}</label>
                <UiSelect :model-value="dialect" @update:model-value="switchDialect"
                    :aria-label="t('iotAssembly.addressDialect')" class="dialect">
                    <UiOption v-for="value in ['pdu0', 'pdu1', 'modicon']" :key="value" :value="value"
                        :label="t(`iotAssembly.dialects.${value}`)" />
                </UiSelect>
                <UiCheckbox v-model="advanced">{{ t('iotAssembly.conversionColumns') }}</UiCheckbox>
            </div>
        </header>
        <p v-if="!properties.length" class="hint">
            {{ t('iotAssembly.modelFieldsEmpty') }}
        </p>
        <UiAlert v-if="unmapped.length" type="warning" :closable="false" :title="t('iotAssembly.unmappedPoints')" />
        <UiTable v-if="unmapped.length" :data="unmapped"><UiTableColumn prop="key"
                :label="t('iotAssembly.property')" />
            <UiTableColumn :label="t('iotAssembly.operation')"><template #default="{ row }">
                    <UiSelect :model-value="row.key" :aria-label="t('iotAssembly.remapProperty')"
                        @update:model-value="remap(row, $event)"><UiOption
                            v-for="property in properties.filter((p) => !state.binding(p.key))" :key="property.key"
                            :value="property.key" :label="property.title" /></UiSelect> </template></UiTableColumn>
            <UiTableColumn :label="t('iotAssembly.removeBinding')" width="120">
                <template #default="{ row }"><UiButton link type="danger" @click="removeUnmapped(row)">{{
                    t('iotAssembly.removeBinding')
                        }}</UiButton></template>
            </UiTableColumn>
        </UiTable>
        <UiTable :data="state.rows.value" row-key="property.key" border class="mapping-table">
            <UiTableColumn :label="t('iotAssembly.property')" min-width="200" fixed>
                <template #default="{ row }"><strong>{{ row.property.title }}</strong><small>{{ row.property.key
                        }}</small>
                    <span v-if="row.error" class="error" role="alert">{{ row.error }}</span>
                    <span v-else-if="row.address && !state.binding(row.property.key)" class="pending">
                        {{ t('iotAssembly.addressUncommitted') }}
                    </span></template>
            </UiTableColumn>
            <UiTableColumn v-if="!fixedConnectionId" :label="t('iotAssembly.connection')" min-width="175">
                <template #default="{ row }"><UiSelect :model-value="row.connectionId || undefined" clearable
                        :aria-label="label(row, 'connection')" @update:model-value="state.bind(row, $event || '')">
                        <UiOption v-for="link in connections" :key="link.id" :value="link.id!" :label="link.name" />
                    </UiSelect></template>
            </UiTableColumn>
            <ModbusAddressColumns :connections="connections" :drivers="drivers" :dialect="dialect"
                :get-binding="state.binding" @change-area="state.changeArea" @commit="state.commit"
                @start-draft="state.startDraft" />
            <PropertyConversionColumns v-if="advanced" :get-binding="state.binding" />
            <UiTableColumn v-if="advanced" :label="t('iotAssembly.connectionAddress')" min-width="260">
                <template #default="{ row }"><code>{{
                    state.binding(row.property.key)?.readAddress ||
                    state.binding(row.property.key)?.writeAddress
                }}</code></template>
            </UiTableColumn>
            <UiTableColumn :label="t('iotAssembly.remark')" min-width="180">
                <template #default="{ row }"><UiInput v-if="state.binding(row.property.key)" :model-value="remark(row)"
                        :aria-label="label(row, 'remark')" @update:model-value="setRemark(row, $event)" /></template>
            </UiTableColumn>
        </UiTable>
    </section>
</template>
<script setup lang="ts">
import { UiSelect, UiOption, UiCheckbox, UiAlert, UiTable, UiTableColumn, UiButton, UiInput } from '@zjarlin/ui-overlay'
import { useMessage, useMessageBox } from '@zjarlin/ui-ports/host/message'
import { computed, ref, toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
    Affordance,
    ConnectionConfiguration,
    DriverDescriptor,
    PropertyConfiguration
} from '../shared/types.ts'
import ModbusAddressColumns from './ModbusAddressColumns.vue'
import PropertyConversionColumns from './PropertyConversionColumns.vue'
import type { ModbusDialect } from './protocolAddress.ts'
import { useModbusMapping, type MappingDraft } from './useModbusMapping.ts'
const props = defineProps<{
    properties: Affordance[]
    connections: ConnectionConfiguration[]
    drivers: DriverDescriptor[]
    /** 属性归属判定；缺省整台设备的点位都归本表。 */
    owns?: (key: string) => boolean
    /** 实例内已绑定唯一连接时隐藏连接列，点位自动落到这条连接。 */
    fixedConnectionId?: string
    /** 点位 key → 交互实例 id；新建绑定必须带上，否则后端唯一性校验拒绝保存。 */
    interactionIdOf?: (key: string) => string | undefined
}>()
const model = defineModel<PropertyConfiguration[]>({ required: true })
const { t } = useI18n()
const dialect = ref<ModbusDialect>('pdu0')
const advanced = ref(false)
const state = useModbusMapping(
    toRef(props, 'properties'),
    toRef(props, 'connections'),
    model,
    computed(() => props.fixedConnectionId),
    (key) => props.interactionIdOf?.(key)
)
const owns = (key: string) => (props.owns ? props.owns(key) : true)
const unmapped = computed(() =>
    model.value.filter(
        (point) => owns(point.key) && !props.properties.some((property) => property.key === point.key)
    )
)
const label = (row: MappingDraft, key: string) =>
    `${row.property.title} · ${t(`iotAssembly.${key}`)}`
const remark = (row: MappingDraft) =>
    String(state.binding(row.property.key)?.parameters?.remark || '')
function setRemark(row: MappingDraft, value: string) {
    const point = state.binding(row.property.key)
    if (point) point.parameters = { ...point.parameters, remark: value }
}
function switchDialect(value: ModbusDialect) {
    if (state.rows.value.some((row) => row.addressError)) {
        useMessage().error(t('iotAssembly.mappingInvalid'))
        return
    }
    dialect.value = value
}
function validate() {
    // 保存链路先走这里；未落绑定的地址草稿先提交，否则 PUT 的 properties 会是空数组。
    state.flushDrafts()
    if (state.validate()) return true
    useMessage().error(t('iotAssembly.mappingInvalid'))
    return false
}
function remap(point: PropertyConfiguration, key: string) {
    point.key = key
    state.refreshProperty(key)
}
async function removeUnmapped(point: PropertyConfiguration) {
    try {
        await useMessageBox().confirm(
            t('iotAssembly.removeBindingConfirm', { key: point.key }),
            t('iotAssembly.removeBinding')
        )
    } catch {
        return
    }
    const index = model.value.indexOf(point)
    if (index >= 0) model.value.splice(index, 1)
}
defineExpose({ validate, dirty: state.dirty })
</script>
<style scoped>
.mapping-panel {
    display: grid;
    gap: 16px;
    min-width: 0;
}
header,
.controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}
.dialect {
    width: 190px;
}
.mapping-table :deep(.el-input-number),
.mapping-table :deep(.el-select) {
    width: 100%;
}
small {
    display: block;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}
.error {
  display: block;
  color: var(--el-color-danger);
  font-size: 12px;
}
.pending {
  display: block;
  color: var(--el-color-warning);
  font-size: 12px;
}
.hint {
    margin: 0;
    color: var(--el-text-color-secondary);
}
code {
    overflow-wrap: anywhere;
}
</style>
