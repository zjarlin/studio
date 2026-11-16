import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import request from '@ui-kit/http'
import type { WorkspaceOwner } from '@ui-kit/components/DetailWorkspacePanel/registry'
import type {
  Capability,
  ConnectionDraft,
  ConnectionBinding,
  ThingDraft,
  ThingBinding,
  ThingModel,
  JsonSchema
} from './types'
import { schemaDefaults, schemaIssues } from './schema'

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

  async function load() {
    busy.value = true
    ready.value = false
    failure.value = ''
    try {
      const [drivers, modelPage, connectionPage, bindingPage, config, binding] = await Promise.all([
        request.get<Capability[]>({ url: '/iot/driver/capabilities' }),
        request.get<{ list: ThingModel[] }>({
          url: '/iot/thing-model/page',
          params: { pageNo: 1, pageSize: 500 }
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
      models.value = modelPage.list || []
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
    thing.thingModelId = id
    const model = models.value.find((item) => String(item.id) === String(id))
    if (model?.identifier && !thing.configuration.thingIdentifier)
      thing.configuration.thingIdentifier = model.identifier
  }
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
          item.thingModelId &&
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
