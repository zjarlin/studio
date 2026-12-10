<template>
    <div v-if="config" class="events-panel">
        <div class="heading"><strong>事件绑定</strong><el-select placeholder="添加模型事件" @change="addEvent"><el-option
                    v-for="e in availableEvents" :key="e.key" :value="e.key"
                    :label="`${e.title} (${e.key})`" /></el-select></div>
        <el-collapse>
            <el-collapse-item v-for="(event, index) in config.events" :key="event.key" :title="event.key"
                :name="event.key">
                <el-form label-width="100px">
                    <el-form-item label="事件来源"><el-radio-group
                            :model-value="event.subscription ? 'native' : 'condition'"
                            @update:model-value="setEventMode(event, $event)"><el-radio
                                value="condition">条件边沿</el-radio><el-radio
                                value="native">原生事件</el-radio></el-radio-group></el-form-item>
                    <template v-if="event.subscription">
                        <el-form-item label="连接"><el-select :model-value="event.connectionId"
                                @update:model-value="setEventConnection(event, $event)"><el-option
                                    v-for="c in nativeConnections('EVENTS')" :key="c.id" :value="c.id!"
                                    :label="c.name" /></el-select></el-form-item>
                        <el-form-item label="事件源地址"><el-input v-model="event.subscription.address"
                                placeholder="i=2253" /></el-form-item>
                        <el-form-item v-if="isOpcUaEvent(event)" label="事件类型">
                            <div class="type-picker">
                                <el-select v-model="event.subscription.eventTypes" multiple allow-create filterable
                                    default-first-option placeholder="EventType NodeId，留空接收全部"><el-option
                                        v-for="type in event.subscription.eventTypes ?? []" :key="type" :value="type"
                                        :label="type" /></el-select>
                                <el-button :loading="browserLoading" @click="openTypeBrowser(event)">浏览</el-button>
                            </div>
                        </el-form-item>
                        <el-form-item label="字段"><el-select v-model="event.subscription.fields" multiple allow-create
                                filterable default-first-option placeholder="留空使用标准事件字段" /></el-form-item>
                    </template>
                    <template v-else-if="event.condition">
                        <el-form-item label="观察属性"><el-select v-model="event.condition.propertyKey"><el-option
                                    v-for="p in properties" :key="p.key" :value="p.key"
                                    :label="p.key" /></el-select></el-form-item>
                        <el-form-item label="比较条件"><el-select v-model="event.condition.operator"><el-option
                                    v-for="(label, key) in operators" :key="key" :value="key"
                                    :label="label" /></el-select></el-form-item>
                        <el-form-item label="条件值">
                            <ValueEditor v-model="event.condition.value"
                                :exact-text="exactIntegerTextAt(event.condition, 'value')"
                                :schema="properties.find((p) => p.key === event.condition?.propertyKey)?.schema" />
                        </el-form-item>
                        <el-form-item label="检查周期"><el-input-number v-model="event.intervalMillis" :min="1000"
                                :max="86400000" />
                            毫秒</el-form-item>
                    </template>
                    <el-button type="danger" plain @click="config.events.splice(index, 1)">移除事件绑定</el-button>
                </el-form>
            </el-collapse-item>
        </el-collapse>
        <el-dialog v-model="browserOpen" title="浏览 OPC UA 事件类型" width="520px">
            <div v-if="browserLoading" class="browser-state">正在读取设备类型树…</div>
            <el-alert v-else-if="browserError" type="error" :closable="false" :title="browserError" />
            <template v-else>
                <el-alert v-if="browserTruncated" type="warning" :closable="false"
                    title="类型树达到浏览上限，列表可能不完整" />
                <el-tree ref="browserTree" class="browser-tree" :data="browserTreeData" node-key="nodeId"
                    :props="{ label: 'displayName', children: 'children' }" show-checkbox check-strictly
                    default-expand-all />
            </template>
            <template #footer>
                <el-button @click="browserOpen = false">取消</el-button>
                <el-button type="primary" :disabled="browserLoading || Boolean(browserError)"
                    @click="applyBrowsedTypes">添加所选</el-button>
            </template>
        </el-dialog>
    </div>
</template>
<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import type { ElTree } from 'element-plus';
import { ElMessage } from 'element-plus';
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
const browserTree = ref<InstanceType<typeof ElTree>>()
async function openTypeBrowser(event: EventBinding) {
    if (!event.connectionId) {
        ElMessage.warning('请先选择事件连接')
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
<style scoped>
.events-panel {
    display: grid;
    gap: 16px;
    min-width: 0;
}

.type-picker {
    display: flex;
    width: 100%;
    gap: 8px;
}

.type-picker .el-select {
    flex: 1;
    min-width: 0;
}

.browser-state {
    min-height: 160px;
    color: var(--el-text-color-secondary);
}

.browser-tree {
    max-height: 420px;
    overflow: auto;
    border: 1px solid var(--el-border-color-lighter);
    padding: 8px;
}

.heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.heading .el-select {
    width: 330px;
    max-width: 100%;
}

</style>
