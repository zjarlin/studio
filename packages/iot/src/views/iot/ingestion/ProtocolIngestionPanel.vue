<template>
  <section class="ingestion-panel">
    <el-alert
      title="这是网关上报接入（MQTT / 四信 / 讯饶等厂商能力）；轮询式 PLC 的地址在「点位」里配置。"
      type="info"
      :closable="false"
    />
    <div class="toolbar"
      ><div><strong>上报连接</strong><span class="hint">先选择厂商能力，再填写连接参数。</span></div
      ><el-button type="primary" plain @click="addConnection">添加上报连接</el-button></div
    >
    <el-empty v-if="!connections.length" description="尚未配置上报连接" />
    <el-collapse v-else v-model="openedConnections">
      <el-collapse-item
        v-for="(connection, index) in connections"
        :key="connection.key"
        :name="connection.key"
      >
        <template #title
          ><strong>{{
            capability(connection.capabilityKey)?.displayName ||
            connection.capabilityKey ||
            '通用连接'
          }}</strong
          ><el-tag size="small" class="tag">{{
            capability(connection.capabilityKey)?.transport || 'JSON'
          }}</el-tag></template
        >
        <el-form label-width="150px">
          <el-form-item label="驱动能力"
            ><el-select
              v-model="connection.capabilityKey"
              clearable
              filterable
              placeholder="通用 JSON / MQTT / HTTP"
              @change="selectConnectionCapability(connection)"
              ><el-option
                v-for="item in capabilities"
                :key="item.capabilityKey"
                :value="item.capabilityKey"
                :label="`${item.vendor} / ${item.displayName} / ${item.transport}`" /></el-select
          ></el-form-item>
          <SchemaFields
            v-if="configSchema(connection)"
            v-model="connection.configuration"
            :schema="configSchema(connection)!"
          />
          <el-form-item label="连接状态"
            ><el-switch v-model="connection.status" :active-value="1" :inactive-value="0"
          /></el-form-item>
          <div class="actions"
            ><el-button @click="validate(connection)">校验配置</el-button
            ><el-button type="danger" plain @click="connections.splice(index, 1)"
              >删除连接</el-button
            ></div
          >
        </el-form>
      </el-collapse-item>
    </el-collapse>

    <div class="toolbar"
      ><div
        ><strong>物模型接入映射</strong
        ><span class="hint">物模型定义属性语义，映射配置解释上报字段和命令载荷。</span></div
      ><el-button type="primary" plain @click="addThing">添加映射</el-button></div
    >
    <el-empty v-if="!things.length" description="尚未配置物模型接入映射" />
    <el-collapse v-else v-model="openedThings">
      <el-collapse-item v-for="(thing, index) in things" :key="thing.key" :name="thing.key">
        <template #title
          ><strong>{{ modelTitle(thing.thingModelId) }}</strong
          ><el-tag size="small" class="tag">{{
            capability(thing.capabilityKey)?.displayName || '通用物模型接入'
          }}</el-tag></template
        >
        <el-form label-width="150px">
          <el-form-item label="物模型"
            ><el-select
              v-model="thing.thingModelId"
              filterable
              @change="selectThingCapability(thing)"
              ><el-option
                v-for="model in thingModels"
                :key="model.id"
                :value="model.id"
                :label="model.name || model.identifier || String(model.id)" /></el-select
          ></el-form-item>
          <el-form-item label="连接配置"
            ><el-select v-model="thing.localConnectionKey" clearable placeholder="不绑定连接"
              ><el-option
                v-for="connection in connections"
                :key="connection.key"
                :value="connection.key"
                :label="
                  capability(connection.capabilityKey)?.displayName ||
                  connection.capabilityKey ||
                  '通用连接'
                " /></el-select
          ></el-form-item>
          <el-form-item label="专有编解码能力"
            ><el-select
              v-model="thing.capabilityKey"
              clearable
              filterable
              placeholder="通用字段映射"
              @change="selectThingCodec(thing)"
              ><el-option
                v-for="item in capabilities"
                :key="item.capabilityKey"
                :value="item.capabilityKey"
                :label="`${item.vendor} / ${item.displayName}`" /></el-select
          ></el-form-item>
          <SchemaFields
            v-if="bindingSchema(thing)"
            v-model="thing.configuration"
            :schema="bindingSchema(thing)!"
          />
          <el-form-item label="映射状态"
            ><el-switch v-model="thing.status" :active-value="1" :inactive-value="0"
          /></el-form-item>
          <div class="actions"
            ><el-button @click="validate(thing)">校验映射</el-button
            ><el-button type="danger" plain @click="things.splice(index, 1)"
              >删除映射</el-button
            ></div
          >
        </el-form>
      </el-collapse-item>
    </el-collapse>

    <el-collapse class="preview">
      <el-collapse-item title="解码 / 编码预览" name="preview">
        <el-form label-width="150px">
          <el-form-item label="预览连接"
            ><el-select v-model="previewConnectionKey" filterable
              ><el-option
                v-for="connection in connections"
                :key="connection.key"
                :value="connection.key"
                :label="
                  capability(connection.capabilityKey)?.displayName ||
                  connection.capabilityKey ||
                  '通用连接'
                " /></el-select
          ></el-form-item>
          <el-form-item label="上报频道"
            ><el-input v-model="channel" placeholder="如 device/state"
          /></el-form-item>
          <el-form-item label="上报载荷"
            ><el-input
              v-model="payload"
              type="textarea"
              :rows="6"
              placeholder="JSON 文本或十六进制报文"
          /></el-form-item>
          <el-form-item label="载荷编码"
            ><el-segmented v-model="payloadEncoding" :options="['TEXT', 'HEX', 'BASE64']"
          /></el-form-item>
          <div class="actions"
            ><el-button type="primary" @click="decodePreview">解码预览</el-button></div
          >
          <el-alert
            v-if="decodeError"
            class="result"
            :title="decodeError"
            type="error"
            :closable="false"
          />
          <pre v-else-if="decoded" class="result">{{ JSON.stringify(decoded, null, 2) }}</pre>
          <el-divider />
          <el-form-item label="属性标识"
            ><el-input v-model="commandIdentifier" placeholder="物模型属性或命令标识"
          /></el-form-item>
          <el-form-item label="命令参数"
            ><el-input
              v-model="commandParameters"
              type="textarea"
              :rows="5"
              placeholder='{"value": 1}'
          /></el-form-item>
          <div class="actions"
            ><el-button type="primary" @click="encodePreview">编码预览</el-button></div
          >
          <el-alert
            v-if="encodeError"
            class="result"
            :title="encodeError"
            type="error"
            :closable="false"
          />
          <el-descriptions v-else-if="encoded" class="result" :column="1" border
            ><el-descriptions-item label="频道">{{ encoded.channel }}</el-descriptions-item
            ><el-descriptions-item label="载荷编码">{{
              encoded.payloadEncoding
            }}</el-descriptions-item
            ><el-descriptions-item label="载荷">
              <pre>{{ encoded.payload }}</pre></el-descriptions-item
            ><el-descriptions-item label="属性">{{
              JSON.stringify(encoded.attributes)
            }}</el-descriptions-item></el-descriptions
          >
        </el-form>
      </el-collapse-item>
    </el-collapse>

    <div class="footer-actions"
      ><el-button @click="load">重新加载</el-button
      ><el-button type="primary" :loading="saving" @click="save">保存协议接入</el-button></div
    >
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import request from '@/config/axios'
import type { WorkspaceOwner } from '@iot/components/DetailWorkspacePanel/registry'
import SchemaFields from './SchemaFields.vue'
import type {
  Capability,
  ConnectionBinding,
  DecodedEvent,
  JsonSchema,
  OutboundPreview,
  ThingBinding,
  ThingModel
} from './types'
import { parseJsonObject, schemaDefaults, schemaErrors } from './schema'

const props = defineProps<{ owner: WorkspaceOwner; record?: Record<string, unknown> }>()
const ownerId = computed(() => Number(props.owner.id))
const capabilities = ref<Capability[]>([])
const genericConnectionSchema = ref<JsonSchema>()
const genericBindingSchema = ref<JsonSchema>()
const thingModels = ref<ThingModel[]>([])
const connections = ref<(ConnectionBinding & { key: string })[]>([])
const things = ref<(ThingBinding & { key: string })[]>([])
const openedConnections = ref<string[]>([])
const openedThings = ref<string[]>([])
const saving = ref(false)
const previewConnectionKey = ref('')
const channel = ref('')
const payload = ref('')
const payloadEncoding = ref('TEXT')
const decoded = ref<DecodedEvent[]>()
const decodeError = ref('')
const commandIdentifier = ref('')
const commandParameters = ref('{}')
const encoded = ref<OutboundPreview>()
const encodeError = ref('')

const capability = (key?: string | null) =>
  capabilities.value.find((item) => item.capabilityKey === key)
const configSchema = (connection: ConnectionBinding): JsonSchema | undefined =>
  capability(connection.capabilityKey)?.configSchema || genericConnectionSchema.value
const bindingSchema = (thing: ThingBinding): JsonSchema | undefined =>
  capability(thing.capabilityKey)?.bindingSchema || genericBindingSchema.value
const modelTitle = (id: string | number) =>
  thingModels.value.find((model) => String(model.id) === String(id))?.name || String(id)
const previewConnection = computed(() =>
  connections.value.find((item) => item.key === previewConnectionKey.value)
)

function defaults(capabilityKey?: string | null, binding = false) {
  const item = capability(capabilityKey)
  const schema =
    (binding ? item?.bindingSchema : item?.configSchema) ||
    (binding ? genericBindingSchema.value : genericConnectionSchema.value)
  return schemaDefaults(schema, item?.defaultConfig || {})
}
function addConnection() {
  const key = crypto.randomUUID()
  connections.value.push({
    key,
    status: 1,
    capabilityKey: null,
    capabilityVersion: null,
    configuration: defaults()
  })
  openedConnections.value = [key]
}
function selectConnectionCapability(connection: ConnectionBinding) {
  connection.configuration = defaults(connection.capabilityKey)
}
function addThing() {
  const key = crypto.randomUUID()
  things.value.push({
    key,
    status: 1,
    thingModelId: thingModels.value[0]?.id || '',
    connectionBindingId: null,
    localConnectionKey: connections.value[0]?.key,
    capabilityKey: null,
    capabilityVersion: null,
    configuration: defaults(undefined, true)
  })
  openedThings.value = [key]
}
function selectThingCapability(thing: ThingBinding & { key: string }) {
  const model = thingModels.value.find((item) => String(item.id) === String(thing.thingModelId))
  thing.configuration = defaults(thing.capabilityKey, true)
  if (model?.identifier) thing.configuration.thingIdentifier = model.identifier
}
function selectThingCodec(thing: ThingBinding & { key: string }) {
  thing.configuration = defaults(thing.capabilityKey, true)
}
async function load() {
  const [
    capabilityList,
    models,
    connectionResult,
    thingResult,
    connectionSchema,
    bindingSchemaResult
  ] = await Promise.all([
    request.get<Capability[]>({ url: '/iot/driver/capabilities' }),
    request.get<{ list: ThingModel[] }>({
      url: '/iot/thing-model/page',
      params: { pageNo: 1, pageSize: 500 }
    }),
    request.get<{ list: ConnectionBinding[] }>({
      url: '/iot/driver-binding/page',
      params: { pageNo: 1, pageSize: 500, ownerNodeId: ownerId.value }
    }),
    request.get<{ list: ThingBinding[] }>({
      url: '/iot/thing-binding/page',
      params: { pageNo: 1, pageSize: 500, ownerNodeId: ownerId.value }
    }),
    request.get<JsonSchema>({ url: '/iot/ingestion/connection-schema' }),
    request.get<JsonSchema>({ url: '/iot/ingestion/binding-schema' })
  ])
  capabilities.value = capabilityList
  genericConnectionSchema.value = connectionSchema
  genericBindingSchema.value = bindingSchemaResult
  thingModels.value = models.list || []
  connections.value = (connectionResult.list || []).map((item) => ({
    ...item,
    key: String(item.id)
  }))
  things.value = (thingResult.list || []).map((item) => ({
    ...item,
    key: String(item.id),
    localConnectionKey: connections.value.find(
      (connection) => String(connection.id) === String(item.connectionBindingId)
    )?.key
  }))
}
function normalizedConnection(connection: ConnectionBinding) {
  const item = capability(connection.capabilityKey)
  return {
    id: connection.id,
    status: connection.status,
    capabilityKey: connection.capabilityKey || null,
    capabilityVersion: item?.version || null,
    ownerNodeId: ownerId.value,
    configuration: connection.configuration
  }
}
function normalizedThing(thing: ThingBinding) {
  const item = capability(thing.capabilityKey)
  const connection = connections.value.find((item) => item.key === thing.localConnectionKey)
  return {
    id: thing.id,
    status: thing.status,
    thingModelId: thing.thingModelId,
    connectionBindingId: connection?.id || null,
    capabilityKey: thing.capabilityKey || null,
    capabilityVersion: item?.version || null,
    ownerNodeId: ownerId.value,
    configuration: thing.configuration
  }
}
async function persist(
  item: { key: string; id?: string | number },
  data: Record<string, unknown>,
  base: string
) {
  if (item.id === undefined)
    Object.assign(item, await request.post({ url: `${base}/create`, data }))
  else await request.put({ url: `${base}/update`, data })
}
async function save() {
  const errors = [
    ...connections.value.flatMap((item) => schemaErrors(configSchema(item), item.configuration)),
    ...things.value.flatMap((item) => schemaErrors(bindingSchema(item), item.configuration))
  ]
  if (errors.length) {
    ElMessage.error(errors[0])
    return
  }
  saving.value = true
  try {
    for (const connection of connections.value)
      await persist(connection, normalizedConnection(connection), '/iot/driver-binding')
    for (const thing of things.value)
      await persist(thing, normalizedThing(thing), '/iot/thing-binding')
    await load()
    ElMessage.success('协议接入配置已保存')
  } finally {
    saving.value = false
  }
}
async function validate(item: ConnectionBinding | ThingBinding) {
  const binding = !('thingModelId' in item)
  const result = await request.post<{ valid: boolean; errors: string[] }>({
    url: '/iot/ingestion/config/validate',
    data: {
      capabilityKey: item.capabilityKey || null,
      config: item.configuration,
      binding: !binding
    }
  })
  if (result.valid) ElMessage.success('配置校验通过')
  else ElMessage.error(result.errors.join('；'))
}
async function decodePreview() {
  decodeError.value = ''
  decoded.value = undefined
  try {
    decoded.value = await request.post<DecodedEvent[]>({
      url: '/iot/ingestion/decode-preview',
      data: {
        capabilityKey: previewConnection.value?.capabilityKey || null,
        channel: channel.value,
        payload: payload.value,
        payloadEncoding: payloadEncoding.value,
        config: previewConnection.value?.configuration || {},
        attributes: commandAttributes()
      }
    })
  } catch (error) {
    decodeError.value = error instanceof Error ? error.message : String(error)
  }
}
async function encodePreview() {
  encodeError.value = ''
  encoded.value = undefined
  try {
    encoded.value = await request.post<OutboundPreview>({
      url: '/iot/ingestion/encode-preview',
      data: {
        capabilityKey: previewConnection.value?.capabilityKey || null,
        thingIdentifier: commandIdentifier.value,
        parameters: parseJsonObject(commandParameters.value, '命令参数'),
        config: previewConnection.value?.configuration || {},
        attributes: commandAttributes()
      }
    })
  } catch (error) {
    encodeError.value = error instanceof Error ? error.message : String(error)
  }
}
function commandAttributes() {
  const key = (props.record as any)?.gatewayDeviceKey || (props.record as any)?.deviceKey
  return key ? { gatewayDeviceKey: String(key) } : {}
}
async function beforeLeave() {
  return true
}
defineExpose({ beforeLeave })
onMounted(load)
</script>

<style scoped>
.ingestion-panel {
  display: grid;
  gap: 18px;
  min-height: 420px;
}
.toolbar,
.footer-actions,
.actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.toolbar {
  justify-content: space-between;
}
.toolbar > div {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}
.hint {
  color: var(--el-text-color-secondary);
}
.tag {
  margin-left: 10px;
}
.preview {
  margin-top: 6px;
}
.result {
  margin-top: 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.footer-actions {
  position: sticky;
  bottom: 0;
  padding: 12px 0;
  background: var(--el-bg-color);
  justify-content: flex-end;
}
@media (max-width: 640px) {
  .ingestion-panel :deep(.el-form-item) {
    display: block;
  }
  .ingestion-panel :deep(.el-form-item__label) {
    width: auto !important;
    justify-content: flex-start;
  }
  .ingestion-panel :deep(.el-form-item__content) {
    margin-left: 0 !important;
  }
}
</style>
