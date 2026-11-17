import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import request from '@ui-kit/http'
import type { WorkspaceOwner } from '@iot/components/DetailWorkspacePanel/registry'
import type {
  Capability,
  ConnectionDraft,
  ConnectionBinding,
  ThingDraft,
  ThingBinding,
  ThingModel,
  JsonSchema
} from './types'
import type { AssemblyView, ModelDocument } from '../assembly/shared/types'
import { schemaDefaults, schemaIssues } from './schema'

/** 从当前 owner 引用的 WoT 文档里取属性中文名，找不到时回退到标识。 */
function propertyTitle(documents: ModelDocument[], fullKey: string): string {
  const plain = fullKey.includes('.') ? fullKey.slice(fullKey.lastIndexOf('.') + 1) : fullKey
  for (const document of documents) {
    try {
      const definition = JSON.parse(document.document)?.properties?.[plain]
      if (definition?.title) return String(definition.title)
    } catch {
      // 单个文档损坏不影响其它候选，回退到标识。
    }
  }
  return plain
}

export function useIngestionConfiguration(owner: WorkspaceOwner) {
  const { t } = useI18n()
  const capabilities = ref<Capability[]>([])
  const models = ref<ThingModel[]>([])
  const connections = ref<ConnectionDraft[]>([])
  const things = ref<ThingDraft[]>([])
  const genericConnection = ref<JsonSchema>()
  const genericBinding = ref<JsonSchema>()
  const busy = ref(false)
  const ready = ref(false)
  const failure = ref('')
  const selected = ref('')
  const baseline = ref('')
  const removedConnections = ref<(string | number)[]>([])
  const removedThings = ref<(string | number)[]>([])
  const snapshot = () =>
    JSON.stringify([connections.value, things.value, removedConnections.value, removedThings.value])
  const dirty = computed(() => ready.value && snapshot() !== baseline.value)
  const active = computed(() => connections.value.find((item) => item.key === selected.value))
  const activeThings = computed(() =>
    things.value.filter((item) => item.localConnectionKey === selected.value)
  )
  const orphanThings = computed(() =>
    things.value.filter(
      (item) => !connections.value.some((connection) => connection.key === item.localConnectionKey)
    )
  )
  const capability = (key?: string | null) =>
    capabilities.value.find((item) => item.capabilityKey === key)
  const connectionSchema = (item: ConnectionBinding) =>
    item.capabilityKey ? capability(item.capabilityKey)?.configSchema : genericConnection.value
  const bindingSchema = (item: ThingBinding) =>
    item.capabilityKey ? capability(item.capabilityKey)?.bindingSchema : genericBinding.value
  const title = (item: ConnectionDraft) =>
    capability(item.capabilityKey)?.displayName || item.capabilityKey || t('iotIngestion.generic')
  const modelTitle = (id: string | number) =>
    models.value.find((model) => String(model.id) === String(id))?.name || String(id)
  /** 当前 owner 是所有者的产品/设备：装配以业务 id 为键，模型库挂在它的图节点下。 */
  const assemblyKind = owner.modelCode === 'iotProduct' ? 'product' : 'device'

  async function load() {
    busy.value = true
    ready.value = false
    failure.value = ''
    try {
      const [drivers, assembly, connectionPage, bindingPage, config, binding] = await Promise.all([
        request.get<Capability[]>({ url: '/iot/driver/capabilities' }),
        request.get<AssemblyView>({
          url: `/iot/${assemblyKind}/assembly`,
          params: { id: String(owner.id) }
        }),
        request.get<{ list: ConnectionBinding[] }>({
          url: '/iot/driver-binding/page',
          params: { pageNo: 1, pageSize: 500, ownerNodeId: String(owner.id) }
        }),
        request.get<{ list: ThingBinding[] }>({
          url: '/iot/thing-binding/page',
          params: { pageNo: 1, pageSize: 500, ownerNodeId: String(owner.id) }
        }),
        request.get<JsonSchema>({ url: '/iot/ingestion/connection-schema' }),
        request.get<JsonSchema>({ url: '/iot/ingestion/binding-schema' })
      ])
      capabilities.value = drivers
      // 下拉只列当前产品/设备有效物模型的属性项（本体 + 组件实例，键已带组件前缀）。
      models.value = (assembly.interactions || [])
        .filter((item) => item.kind === 'PROPERTY')
        .map((item) => ({
          id: item.key,
          identifier: item.key,
          name: propertyTitle(assembly.models || [], item.key),
          kind: 'PROPERTY' as const
        }))
      genericConnection.value = config
      genericBinding.value = binding
      connections.value = (connectionPage.list || []).map((item) => ({
        ...item,
        key: String(item.id)
      }))
      things.value = (bindingPage.list || []).map((item) => ({
        ...item,
        key: String(item.id),
        localConnectionKey: connections.value.find(
          (connection) => String(connection.id) === String(item.connectionBindingId)
        )?.key
      }))
      removedConnections.value = []
      removedThings.value = []
      if (!connections.value.some((item) => item.key === selected.value))
        selected.value = connections.value[0]?.key || ''
      baseline.value = snapshot()
      ready.value = true
    } catch (error) {
      failure.value = t('iotIngestion.loadFailed')
    } finally {
      busy.value = false
    }
  }
  function addConnection() {
    const key = crypto.randomUUID()
    connections.value.push({
      key,
      status: 1,
      capabilityKey: null,
      configuration: schemaDefaults(genericConnection.value)
    })
    selected.value = key
  }
  async function changeProtocol(item: ConnectionDraft, key: string | null) {
    if (item.capabilityKey === key) return
    if (things.value.some((thing) => thing.localConnectionKey === item.key)) {
      ElMessage.warning(t('iotIngestion.connectionInUse'))
      return
    }
    if (Object.keys(item.configuration).length) {
      try {
        await ElMessageBox.confirm(t('iotIngestion.changeProtocol'), t('iotIngestion.context'))
      } catch {
        return
      }
    }
    item.capabilityKey = key
    item.capabilityVersion = capability(key)?.version || null
    item.configuration = schemaDefaults(
      connectionSchema(item),
      capability(key)?.defaultConfig || {}
    )
  }
  function addThing() {
    if (!active.value) return
    const key = crypto.randomUUID()
    const thing: ThingDraft = {
      key,
      status: 1,
      thingModelId: '',
      localConnectionKey: active.value.key,
      capabilityKey: active.value.capabilityKey,
      capabilityVersion: active.value.capabilityVersion,
      configuration: schemaDefaults(bindingSchema({ ...active.value, thingModelId: '' }))
    }
    things.value.push(thing)
  }
  function selectModel(thing: ThingDraft, id: string | number) {
    // WoT 属性以完整标识落到 configuration.thingIdentifier；thing_model_id 用 0 作哨兵。
    // 旧记录（>0）仍指向 iot_thing_model，运行时据此选择白名单来源，读写时保持原值兼容。
    if (typeof id === 'string' && models.value.some((item) => item.id === id)) {
      thing.thingModelId = 0
      thing.configuration.thingIdentifier = id
    } else {
      thing.thingModelId = id
    }
  }
  /** 映射是否已绑定属性：新记录看标识，旧记录回退看 thingModelId。 */
  const hasModel = (item: ThingBinding) =>
    Boolean(item.configuration?.thingIdentifier) || Boolean(item.thingModelId)
  async function remove(item: ConnectionDraft | ThingDraft) {
    const isThing = 'thingModelId' in item
    if (!isThing && things.value.some((thing) => thing.localConnectionKey === item.key)) {
      ElMessage.warning(t('iotIngestion.connectionInUse'))
      return
    }
    try {
      await ElMessageBox.confirm(t('iotIngestion.removeConfirm'), t('iotIngestion.removeTitle'))
    } catch {
      return
    }
    if (isThing) {
      if (item.id !== undefined) removedThings.value.push(item.id)
      things.value = things.value.filter((thing) => thing.key !== item.key)
    } else {
      if (item.id !== undefined) removedConnections.value.push(item.id)
      connections.value = connections.value.filter((connection) => connection.key !== item.key)
      selected.value = connections.value[0]?.key || ''
    }
  }
  function valid() {
    return (
      ready.value &&
      !busy.value &&
      connections.value.every(
        (item) =>
          connectionSchema(item) && !schemaIssues(connectionSchema(item), item.configuration).length
      ) &&
      things.value.every(
        (item) =>
          hasModel(item) &&
          item.localConnectionKey &&
          connections.value.some((connection) => connection.key === item.localConnectionKey) &&
          bindingSchema(item) &&
          !schemaIssues(bindingSchema(item), item.configuration).length
      )
    )
  }
  async function persist(
    item: ConnectionDraft | ThingDraft,
    data: Record<string, unknown>,
    base: string
  ) {
    if (item.id !== undefined) {
      await request.put({ url: `${base}/update`, data })
      return
    }
    const result = await request.post<{ id: string | number } | string | number>({
      url: `${base}/create`,
      data
    })
    item.id = typeof result === 'object' ? result.id : result
    if (item.id === undefined || item.id === null) throw new Error(t('iotIngestion.saveFailed'))
  }
  async function save() {
    if (!valid()) return false
    if (!dirty.value) return true
    busy.value = true
    failure.value = ''
    try {
      for (const item of connections.value) {
        await persist(
          item,
          {
            id: item.id,
            status: item.status,
            capabilityKey: item.capabilityKey || null,
            capabilityVersion: item.capabilityVersion || null,
            ownerNodeId: String(owner.id),
            configuration: item.configuration
          },
          '/iot/driver-binding'
        )
      }
      for (const item of things.value) {
        const connection = connections.value.find(
          (connection) => connection.key === item.localConnectionKey
        )
        await persist(
          item,
          {
            id: item.id,
            status: item.status,
            thingModelId: item.thingModelId,
            connectionBindingId: connection?.id,
            capabilityKey: item.capabilityKey || null,
            capabilityVersion: item.capabilityVersion || null,
            ownerNodeId: String(owner.id),
            configuration: item.configuration
          },
          '/iot/thing-binding'
        )
      }
      // 先删除映射再删除连接，成功项立即出队；失败重试不会重建已保存的草稿。
      for (const [queue, base] of [
        [removedThings, '/iot/thing-binding'],
        [removedConnections, '/iot/driver-binding']
      ] as const) {
        while (queue.value.length) {
          await request.delete({
            url: `${base}/delete`,
            params: { id: queue.value[0] }
          })
          queue.value.shift()
        }
      }
      baseline.value = snapshot()
      return true
    } catch {
      failure.value = t('iotIngestion.saveFailed')
      return false
    } finally {
      busy.value = false
    }
  }
  return {
    capabilities,
    models,
    connections,
    things,
    busy,
    ready,
    failure,
    selected,
    dirty,
    active,
    activeThings,
    orphanThings,
    capability,
    connectionSchema,
    bindingSchema,
    title,
    modelTitle,
    hasModel,
    load,
    addConnection,
    changeProtocol,
    addThing,
    selectModel,
    remove,
    valid,
    save
  }
}
