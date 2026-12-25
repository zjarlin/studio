<template>
    <section ref="root" v-loading="state.busy.value" class="ingestion-panel" :aria-label="t('iotIngestion.title')">
        <header class="section-heading">
            <strong>{{ t('iotIngestion.title') }}</strong>
            <UiButton plain :disabled="!state.ready.value" @click="addConnection">{{
                t('iotIngestion.addConnection')
                }}</UiButton>
        </header>
        <UiAlert v-if="state.failure.value" :title="state.failure.value" type="error" :closable="false" />
        <p v-if="!state.connections.value.length && state.ready.value" class="empty-state">
            {{ t('iotIngestion.noConnections') }}
        </p>
        <template v-if="state.connections.value.length">
            <UiSelect :model-value="state.selected.value" @update:model-value="selectConnection"
                :aria-label="t('iotIngestion.connection')" class="connection-picker">
                <UiOption v-for="(connection, index) in state.connections.value" :key="connection.key"
                    :value="connection.key" :label="`${index + 1}. ${state.title(connection)}`" />
            </UiSelect>
            <template v-if="active">
                <div class="context-bar">
                    <span>{{ t('iotIngestion.context') }}</span>
                    <UiSelect :model-value="active.capabilityKey || genericKey" :aria-label="t('iotIngestion.codec')"
                        @update:model-value="changeProtocol(active!, $event === genericKey ? null : $event)">
                        <UiOption :label="t('iotIngestion.generic')" :value="genericKey" />
                        <UiOption v-for="item in state.selectableCapabilities.value" :key="item.capabilityKey"
                            :value="item.capabilityKey" :label="`${item.displayName} · ${item.transport}`" />
                        <UiOption v-if="active.capabilityKey && !state.isSelectableCapability(active.capabilityKey)"
                            :key="active.capabilityKey" :value="active.capabilityKey"
                            :label="`${state.capability(active.capabilityKey)?.displayName || active.capabilityKey} · ${t('iotIngestion.pollingOnly')}`"
                            disabled />
                    </UiSelect>
                    <UiTag v-if="transport" size="small">{{ transport }}</UiTag>
                    <UiSwitch v-model="active.status" :active-value="1" :inactive-value="0"
                        :aria-label="t('iotIngestion.enabled')" />
                    <UiButton type="danger" text @click="state.remove(active)">{{
                        t('iotIngestion.remove')
                        }}</UiButton>
                </div>
                <UiForm v-if="state.connectionSchema(active)" label-position="top">
                    <SchemaFields :sample="state.bindingSample.value"
                        :key="`${renderRevision}:${active.key}:${active.capabilityKey}`" v-model="active.configuration"
                        :schema="state.connectionSchema(active)!" :show-errors="showErrors"
                        @validity="invalid[active!.key] = !$event" @draft="draftEdited = true" />
                </UiForm>
                <UiAlert v-else :title="t('iotIngestion.unavailable')" type="error" :closable="false" />
                <header class="section-heading">
                    <strong>{{ t('iotIngestion.mapping') }}</strong>
                    <UiButton plain @click="state.addThing">{{ t('iotIngestion.addMapping') }}</UiButton>
                </header>
                <p v-if="!state.activeThings.value.length" class="empty-state">
                    {{ t('iotIngestion.noMappings') }}
                </p>
                <div v-for="thing in state.activeThings.value" :key="thing.key" class="mapping-card">
                    <div class="context-bar">
                        <template v-if="state.mappingModes(thing).length > 1">
                            <span>{{ t('iotIngestion.mappingMode') }}</span>
                            <UiSelect :model-value="state.mappingMode(thing)"
                                :aria-label="t('iotIngestion.mappingMode')"
                                @update:model-value="state.setMappingMode(thing, $event)">
                                <UiOption v-for="mode in state.mappingModes(thing)" :key="mode"
                                    :label="t(`iotIngestion.mode.${mode}`)" :value="mode" />
                            </UiSelect>
                        </template>
                        <template v-if="state.mappingMode(thing) === 'single'">
                            <UiSelect :model-value="String(thing.configuration.thingIdentifier || thing.thingModelId || '') ||
                                undefined
                                " filterable :aria-label="t('iotIngestion.model')" :placeholder="t('iotIngestion.selectModel')"
                                @update:model-value="state.selectModel(thing, $event)">
                                <UiOption v-for="model in state.models.value" :key="model.id" :value="model.id"
                                    :label="model.name || model.identifier || String(model.id)" />
                            </UiSelect>
                        </template>
                        <span v-else class="batch-hint">{{
                            t(`iotIngestion.hint.${state.mappingMode(thing)}`)
                            }}</span>
                        <UiTag size="small" type="info">{{
                            state.capability(thing.capabilityKey)?.displayName ||
                            thing.capabilityKey ||
                            t('iotIngestion.generic')
                            }}</UiTag>
                        <UiTooltip v-if="state.inheritanceKeys(thing).length" :content="t('iotIngestion.inheritHint')">
                            <span class="inherit-toggle">
                                {{ t('iotIngestion.inheritConnection') }}
                                <UiSwitch :model-value="state.isInheriting(thing)"
                                    @update:model-value="state.setInheritConnection(thing, Boolean($event))" />
                            </span>
                        </UiTooltip>
                        <UiButton v-if="state.hasSampleMapping.value && state.mappingMode(thing) === 'single'" plain
                            @click="state.useSampleMapping(thing)">{{ t('iotIngestion.useSampleMapping') }}</UiButton>
                        <UiSwitch v-model="thing.status" :active-value="1" :inactive-value="0"
                            :aria-label="t('iotIngestion.enabled')" />
                        <UiButton type="danger" text @click="state.remove(thing)">{{
                            t('iotIngestion.remove')
                            }}</UiButton>
                    </div>
                    <span v-if="showErrors && !state.hasModel(thing)" class="field-error" role="alert">{{
                        t(
                            state.mappingMode(thing) === 'device'
                                ? 'iotIngestion.selectSourceNode'
                                : 'iotIngestion.selectModel'
                        )
                        }}</span>
                    <UiForm
                        v-if="state.bindingSchema(thing) && Object.keys(state.bindingSchema(thing)!.properties || {}).length"
                        label-position="top">
                        <SchemaFields :sample="state.bindingSample.value"
                            :key="`${renderRevision}:${thing.key}:${thing.capabilityKey}`" v-model="thing.configuration"
                            :schema="state.bindingSchema(thing)!" :show-errors="showErrors"
                            @validity="invalid[thing.key] = !$event" @draft="onThingDraft(thing)" />
                    </UiForm>
                    <UiAlert v-else-if="!state.bindingSchema(thing)" :title="t('iotIngestion.unavailable')"
                        type="error" :closable="false" />
                </div>
                <ProtocolPreview :key="active.key" :connection="active" :record="record"
                    :sample="state.bindingSample.value" :sample-encoding="state.bindingSampleEncoding.value"
                    :config="state.previewConfiguration.value" :context="state.previewContext.value"
                    :can-decode="state.canDecode.value" />
            </template>
        </template>
        <div v-for="thing in state.orphanThings.value" :key="thing.key" class="context-bar">
            <span class="field-error">{{ String(thing.configuration.thingIdentifier || thing.thingModelId) }} · {{
                t('iotIngestion.selectConnection') }}</span>
            <UiSelect v-model="thing.localConnectionKey" :aria-label="t('iotIngestion.selectConnection')">
                <UiOption v-for="connection in state.connections.value" :key="connection.key" :value="connection.key"
                    :label="state.title(connection)" />
            </UiSelect>
            <UiButton type="danger" text @click="state.remove(thing)">{{
                t('iotIngestion.remove')
                }}</UiButton>
        </div>
    </section>
</template>
<script setup lang="ts">
import { UiButton, UiAlert, UiSelect, UiOption, UiTag, UiSwitch, UiForm, UiTooltip } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import type { WorkspaceOwner } from '@zjarlin/ui-compose/detail-workspace-panel/registry'
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ProtocolPreview from './ProtocolPreview.vue'
import { schemaIssues } from './schema.ts'
import SchemaFields from './SchemaFields.vue'
import type { ThingDraft } from './types.ts'
import { useIngestionConfiguration } from './useIngestionConfiguration.ts'
const props = defineProps<{
    owner: WorkspaceOwner
    record?: Record<string, unknown>
}>()
const { t } = useI18n()
const genericKey = '__generic_mapping__'
const state = useIngestionConfiguration(props.owner)
const active = state.active
const root = ref<HTMLElement>()
const renderRevision = ref(0)
const showErrors = ref(false)
const draftEdited = ref(false)
const invalid = reactive<Record<string, boolean>>({})
const dirty = computed(() => state.dirty.value || draftEdited.value)
const transport = computed(
    () =>
        state.capability(active.value?.capabilityKey)?.transport ||
        active.value?.configuration.transport
)
/** 用户主动换连接/换协议时清掉已卸载表单的校验状态；程序化跳转不能清，否则标红会立刻消失。 */
function forgetActiveValidation() {
    showErrors.value = false
    if (active.value) delete invalid[active.value.key]
    for (const item of state.activeThings.value) delete invalid[item.key]
}
function onThingDraft(thing: ThingDraft) {
    draftEdited.value = true
    state.syncGenericMapping(thing)
}
/** 校验覆盖所有连接与映射，但界面只渲染当前选中连接；找出第一个出错项所属的连接。 */
function firstProblemConnection(): string | null {
    for (const item of state.connections.value) {
        const schema = state.connectionSchema(item)
        if (!schema || schemaIssues(schema, item.configuration).length) return item.key
    }
    for (const item of state.things.value) {
        const schema = state.bindingSchema(item)
        const broken =
            !state.hasModel(item) ||
            !item.localConnectionKey ||
            !state.connections.value.some((connection) => connection.key === item.localConnectionKey) ||
            !schema ||
            !!schemaIssues(schema, item.configuration).length
        if (broken) return item.localConnectionKey || state.connections.value[0]?.key || null
    }
    return null
}
/** 提示「标红字段」时必须把标红滚进视野，否则折叠区/长表单下方的错误永远看不到。 */
function revealFirstError() {
    void nextTick(() => {
        const node =
            root.value?.querySelector<HTMLElement>(
                '.field-error, .el-form-item__error, .el-form-item.is-error'
            ) || root.value
        node?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
}
function canSwitchConnection() {
    if (
        draftEdited.value &&
        active.value &&
        [active.value.key, ...state.activeThings.value.map((item) => item.key)].some(
            (key) => invalid[key]
        )
    ) {
        showErrors.value = true
        useMessage().error(t('iotIngestion.validationFailed'))
        revealFirstError()
        return false
    }
    return true
}
function selectConnection(key: string) {
    if (!canSwitchConnection()) return
    forgetActiveValidation()
    state.selected.value = key
}
function addConnection() {
    if (!canSwitchConnection()) return
    forgetActiveValidation()
    state.addConnection()
}
function changeProtocol(
    item: Parameters<typeof state.changeProtocol>[0],
    key: string | null
) {
    forgetActiveValidation()
    void state.changeProtocol(item, key)
}
function validate() {
    showErrors.value = true
    const keys = [...state.connections.value, ...state.things.value].map((item) => item.key)
    if (state.valid() && !keys.some((key) => invalid[key])) return true
    const target = firstProblemConnection()
    const switched = !!target && target !== state.selected.value
    if (switched) state.selected.value = target!
    useMessage().error(
        t(switched ? 'iotIngestion.validationRedirect' : 'iotIngestion.validationFailed')
    )
    revealFirstError()
    return false
}
async function save() {
    if (!validate()) return false
    const saved = await state.save()
    if (saved) draftEdited.value = false
    return saved
}
async function load() {
    await state.load()
    if (!state.ready.value) return
    draftEdited.value = false
    renderRevision.value++
    showErrors.value = false
    for (const key of Object.keys(invalid)) delete invalid[key]
}
defineExpose({ dirty, validate, save, load })
onMounted(load)
</script>
<style scoped>
.ingestion-panel {
    display: grid;
    gap: 14px;
    min-width: 0;
}
.section-heading,
.context-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}
.section-heading {
    justify-content: space-between;
}
.context-bar {
    padding-bottom: 12px;
}
.context-bar>.el-select {
    width: min(320px, 100%);
}
.batch-hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
.inherit-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
.connection-picker {
    max-width: 480px;
}
.mapping-card {
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    padding: 14px;
}
.empty-state {
    margin: 0;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}
.field-error {
    color: var(--el-color-danger);
    font-size: 13px;
}
</style>
