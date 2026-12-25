<template>
    <div v-if="config" class="events-panel grid gap-4 min-w-0">
        <div class="heading flex items-center justify-between gap-3 flex-wrap"><strong>事件绑定</strong><UiSelect class="w-[330px] max-w-full" placeholder="添加模型事件" @change="addEvent"><UiOption
                    v-for="e in availableEvents" :key="e.key" :value="e.key"
                    :label="`${e.title} (${e.key})`" /></UiSelect></div>
        <UiCollapse>
            <UiCollapseItem v-for="(event, index) in config.events" :key="event.key" :title="event.key"
                :name="event.key">
                <UiForm label-width="100px">
                    <UiFormItem label="事件来源"><UiRadioGroup
                            :model-value="event.subscription ? 'native' : 'condition'"
                            @update:model-value="setEventMode(event, $event)"><UiRadio
                                value="condition">条件边沿</UiRadio><UiRadio
                                value="native">原生事件</UiRadio></UiRadioGroup></UiFormItem>
                    <template v-if="event.subscription">
                        <UiFormItem label="连接"><UiSelect :model-value="event.connectionId"
                                @update:model-value="setEventConnection(event, $event)"><UiOption
                                    v-for="c in nativeConnections('EVENTS')" :key="c.id" :value="c.id!"
                                    :label="c.name" /></UiSelect></UiFormItem>
                        <UiFormItem label="事件源地址"><UiInput v-model="event.subscription.address"
                                placeholder="i=2253" /></UiFormItem>
                        <UiFormItem v-if="isOpcUaEvent(event)" label="事件类型">
                            <div class="type-picker flex w-full gap-2">
                                <UiSelect v-model="event.subscription.eventTypes" multiple allow-create filterable
                                    class="flex-1 min-w-0" default-first-option placeholder="EventType NodeId，留空接收全部"><UiOption
                                        v-for="type in event.subscription.eventTypes ?? []" :key="type" :value="type"
                                        :label="type" /></UiSelect>
                                <UiButton :loading="browserLoading" @click="openTypeBrowser(event)">浏览</UiButton>
                            </div>
                        </UiFormItem>
                        <UiFormItem label="字段"><UiSelect v-model="event.subscription.fields" multiple allow-create
                                filterable default-first-option placeholder="留空使用标准事件字段" /></UiFormItem>
                    </template>
                    <template v-else-if="event.condition">
                        <UiFormItem label="观察属性"><UiSelect v-model="event.condition.propertyKey"><UiOption
                                    v-for="p in properties" :key="p.key" :value="p.key"
                                    :label="p.key" /></UiSelect></UiFormItem>
                        <UiFormItem label="比较条件"><UiSelect v-model="event.condition.operator"><UiOption
                                    v-for="(label, key) in operators" :key="key" :value="key"
                                    :label="label" /></UiSelect></UiFormItem>
                        <UiFormItem label="条件值">
                            <ValueEditor v-model="event.condition.value"
                                :exact-text="exactIntegerTextAt(event.condition, 'value')"
                                :schema="properties.find((p) => p.key === event.condition?.propertyKey)?.schema" />
                        </UiFormItem>
                        <UiFormItem label="检查周期"><UiInputNumber v-model="event.intervalMillis" :min="1000"
                                :max="86400000" />
                            毫秒</UiFormItem>
                    </template>
                    <UiButton type="danger" plain @click="config.events.splice(index, 1)">移除事件绑定</UiButton>
                </UiForm>
            </UiCollapseItem>
        </UiCollapse>
        <UiDialog v-model="browserOpen" title="浏览 OPC UA 事件类型" width="520px">
            <div v-if="browserLoading" class="browser-state min-h-40 text-muted">正在读取设备类型树…</div>
            <UiAlert v-else-if="browserError" type="error" :closable="false" :title="browserError" />
            <template v-else>
                <UiAlert v-if="browserTruncated" type="warning" :closable="false"
                    title="类型树达到浏览上限，列表可能不完整" />
                <UiTree ref="browserTree" class="browser-tree max-h-[420px] overflow-auto border border-solid border-line-lighter p-2" :data="browserTreeData" node-key="nodeId"
                    :props="{ label: 'displayName', children: 'children' }" show-checkbox check-strictly
                    default-expand-all />
            </template>
            <template #footer>
                <UiButton @click="browserOpen = false">取消</UiButton>
                <UiButton type="primary" :disabled="browserLoading || Boolean(browserError)"
                    @click="applyBrowsedTypes">添加所选</UiButton>
            </template>
        </UiDialog>
    </div>
</template>
<script setup lang="ts">
import { UiSelect, UiOption, UiForm, UiFormItem, UiRadioGroup, UiRadio, UiInput, UiButton, UiInputNumber, UiDialog, UiAlert, UiTree, UiCollapse, UiCollapseItem } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { computed, nextTick, ref } from 'vue';
import { exactIntegerTextAt } from '@zjarlin/json-kit/shared';
import ValueEditor from '../observations/ValueEditor.vue';
import type { EventBinding } from '../shared/types.ts';
import type { AssemblyContext } from '../shared/useAssembly.ts';
import type { DeviceEventTypeNode } from '@zjarlin/device-client-ts/shared';
const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value!)
const properties = computed(() =>
    props.context.affordances.value.filter((p) => p.kind === 'PROPERTY')
)
const availableEvents = computed(() =>
    props.context.affordances.value.filter(
        (a) => a.kind === 'EVENT' && !config.value.events.some((b) => b.key === a.key)
    )
)
const nativeConnections = (capability: string) =>
    config.value.connections.filter((c) =>
        props.context.drivers.value
            .find((d) => d.driverId === c.driverId)
            ?.operations.includes(capability)
    )
function isOpcUaConnection(connectionId: string | undefined): boolean {
    const connection = config.value.connections.find(
        (candidate) => candidate.id === connectionId || candidate.name === connectionId
    )
    return String(connection?.driverId || connection?.protocolCode || '').trim().toLowerCase() === 'opcua'
        || String(connection?.protocolCode || '').trim().toLowerCase() === 'opcua'
}
function isOpcUaEvent(event: EventBinding): boolean {
    return isOpcUaConnection(event.connectionId)
}
function setEventConnection(event: EventBinding, connectionId: unknown) {
    event.connectionId = typeof connectionId === 'string' ? connectionId : undefined
    if (!isOpcUaConnection(event.connectionId) && event.subscription) {
        event.subscription.eventTypes = undefined
    }
}
const operators = {
    EQUAL: '等于',
    NOT_EQUAL: '不等于',
    GREATER: '大于',
    GREATER_EQUAL: '大于等于',
    LESS: '小于',
    LESS_EQUAL: '小于等于'
}
const browserOpen = ref(false)
const browserLoading = ref(false)
const browserError = ref('')
const browserTruncated = ref(false)
const browserTreeData = ref<DeviceEventTypeNode[]>([])
const browserTarget = ref<EventBinding>()
const browserTree = ref<InstanceType<typeof UiTree>>()
async function openTypeBrowser(event: EventBinding) {
    if (!event.connectionId) {
        useMessage().warning('请先选择事件连接')
        return
    }
    browserTarget.value = event
    browserOpen.value = true
    browserLoading.value = true
    browserError.value = ''
    browserTruncated.value = false
    browserTreeData.value = []
    try {
        const tree = await props.context.browseEventTypes(event.connectionId)
        browserTreeData.value = [tree]
        browserTruncated.value = tree.truncated === true
        await nextTick()
        browserTree.value?.setCheckedKeys([...(event.subscription?.eventTypes ?? [])])
    } catch (error) {
        browserError.value = error instanceof Error ? error.message : String(error)
    } finally {
        browserLoading.value = false
    }
}
function applyBrowsedTypes() {
    const target = browserTarget.value
    if (!target?.subscription) return
    target.subscription.eventTypes = (browserTree.value?.getCheckedKeys(false) ?? []).map(String)
    browserOpen.value = false
}
function addEvent(key: string) {
    config.value.events.push({
        key,
        condition: { propertyKey: '', operator: 'EQUAL', value: true },
        intervalMillis: 1000
    })
}
function setEventMode(event: EventBinding, mode: unknown) {
    event.connectionId = undefined
    event.subscription = mode === 'native' ? { address: 'i=2253', fields: [], eventTypes: [] } : undefined
    event.condition =
        mode === 'condition' ? { propertyKey: '', operator: 'EQUAL', value: true } : undefined
}
</script>
