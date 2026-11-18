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
  JsonSchema,
  MappingMode
} from './types'
import type { AssemblyView, ModelDocument } from '../assembly/public'
import { omitSchemaKeys, schemaDefaults, schemaForContext, schemaIssues } from './schema'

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
  const activeBindingMeta = computed(() => {
    const cap = capability(active.value?.capabilityKey)
    return cap?.bindingSchema ?? genericBinding.value
  })
  const bindingSample = computed(() => activeBindingMeta.value?.['x-sample'])
  const bindingSampleEncoding = computed(() => {
    const encoding = activeBindingMeta.value?.['x-sample-encoding']
    return typeof encoding === 'string' ? encoding : undefined
  })
  const hasSampleMapping = computed(() => Boolean(activeBindingMeta.value?.['x-sample-config']))
  /** 预览与运行时同构：专有能力用连接配置 + 点位上下文，通用映射只用点位配置。 */
  const previewConfiguration = computed<Record<string, unknown>>(() => {
    const connection = active.value
    const thing = activeThings.value[0]
    if (!connection) return {}
    if (connection.capabilityKey) return connection.configuration
    if (!thing) return {}
    const keys = new Set(Object.keys(bindingSchema(thing)?.properties || {}))
    // 单属性模式的 mappings 是程序合成、Schema 不渲染，但运行时解码必须带上。
    keys.add('mappings')
    keys.add('mappingMode')
    return Object.fromEntries(Object.entries(thing.configuration).filter(([key]) => keys.has(key)))
  })
  /** 通用映射解码必须要有映射配置；专有能力用连接配置即可解码。 */
  const canDecode = computed(() => {
    const connection = active.value
    if (!connection) return false
    if (connection.capabilityKey) return true
    const required = ['recordsPath', 'sourcePath', 'sourceNumberPattern', 'mappings']
    const config = previewConfiguration.value
    return required.every((key) => {
      const value = config[key]
      if (Array.isArray(value)) return value.length > 0
      return typeof value === 'string' ? value.trim().length > 0 : value !== undefined && value !== null
    })
  })
  const previewContext = computed<Record<string, unknown> | null>(
    () => activeThings.value[0]?.configuration || null
  )
  /** 轮询型协议（Modbus/S7）在「现场连接 + 点位地址」配置，不进入上报接入下拉。 */
  const selectableCapabilities = computed(() =>
    capabilities.value.filter((item) => item.pushIngestion !== false)
  )
  const capability = (key?: string | null) =>
    capabilities.value.find((item) => item.capabilityKey === key)
  /** 存量绑定仍可能指向轮询型能力：允许回显，但不允许从下拉重新选回。 */
  const isSelectableCapability = (key?: string | null) =>
    !!key && selectableCapabilities.value.some((item) => item.capabilityKey === key)
  const connectionOf = (item: ThingBinding) =>
    connections.value.find((connection) => connection.key === item.localConnectionKey)
  /** 协议声明的可用模式；缺省只允许单属性。 */
  const mappingModes = (item: ThingBinding): MappingMode[] => {
    const declared = baseBindingSchema(item)?.['x-mapping-modes']
    if (Array.isArray(declared) && declared.length) return declared
    return ['single']
  }
  const contextFor = (
    cap: Capability | undefined,
    configuration: Record<string, unknown>
  ) => ({
    operations: cap?.operations || ['DECODE', 'ENCODE'],
    transport:
      cap?.transport ||
      (typeof configuration.transport === 'string' ? configuration.transport : undefined),
    mode: (configuration.mappingMode || 'single') as MappingMode
  })
  const mappingMode = (item: ThingBinding): MappingMode => {
    const allowed = mappingModes(item)
    const stored = item.configuration?.mappingMode as MappingMode | undefined
    return stored && allowed.includes(stored) ? stored : allowed[0]
  }
  function setMappingMode(thing: ThingDraft, mode: MappingMode) {
    if (!mappingModes(thing).includes(mode)) return
    const next: Record<string, unknown> = { ...thing.configuration, mappingMode: mode }
    if (mode === 'single') {
      const first = Array.isArray(next.mappings) ? next.mappings[0] : undefined
      if (isBatchMapping(first)) {
        if (next.sourceIndex === undefined && typeof first.indexMin === 'number')
          next.sourceIndex = first.indexMin
        if (next.valuePath === undefined && typeof first.valuePath === 'string')
          next.valuePath = first.valuePath
        if (next.sourceNodeKey === undefined && typeof first.sourceNodeKey === 'string')
          next.sourceNodeKey = first.sourceNodeKey
      }
    }
    // 按设备 / 整包模式下不保留属性过滤，否则运行时仍按旧标识拦截事件。
    if (mode === 'device') delete next.thingIdentifier
    if (mode === 'passthrough') {
      delete next.thingIdentifier
      delete next.sourceNodeKey
    }
    thing.configuration = next
    syncGenericMapping(thing)
  }
  function isBatchMapping(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
  }
  /** 单属性模式：把选中的属性标识与来源编号合成为运行时需要的 mappings。 */
  function syncGenericMapping(thing: ThingDraft) {
    if (thing.capabilityKey || mappingMode(thing) !== 'single') return
    const config = thing.configuration
    const identifier = typeof config.thingIdentifier === 'string' ? config.thingIdentifier : ''
    const index = typeof config.sourceIndex === 'number' ? config.sourceIndex : Number(config.sourceIndex)
    if (!identifier || !Number.isFinite(index)) return
    config.mappings = [
      {
        indexMin: index,
        indexMax: index,
        sourceNodeKey: typeof config.sourceNodeKey === 'string' ? config.sourceNodeKey : '',
        identifier,
        valuePath: typeof config.valuePath === 'string' ? config.valuePath : ''
      }
    ]
  }
  /** 载入旧配置时反推单属性字段；批量模式保持 mappings 原样。 */
  function normalizeGenericThing(thing: ThingDraft) {
    if (thing.capabilityKey) return
    if (thing.configuration.mappingMode === undefined) thing.configuration.mappingMode = 'single'
    if (mappingMode(thing) !== 'single') return
    const first = Array.isArray(thing.configuration.mappings)
      ? thing.configuration.mappings[0]
      : undefined
    if (!isBatchMapping(first)) return
    if (thing.configuration.sourceIndex === undefined && typeof first.indexMin === 'number')
      thing.configuration.sourceIndex = first.indexMin
    if (thing.configuration.valuePath === undefined && typeof first.valuePath === 'string')
      thing.configuration.valuePath = first.valuePath
    if (thing.configuration.sourceNodeKey === undefined && typeof first.sourceNodeKey === 'string')
      thing.configuration.sourceNodeKey = first.sourceNodeKey
    syncGenericMapping(thing)
  }
  const baseConnectionSchema = (item: ConnectionBinding) =>
    (item.capabilityKey ? capability(item.capabilityKey)?.configSchema : genericConnection.value)
  const baseBindingSchema = (item: ThingBinding) =>
    (item.capabilityKey ? capability(item.capabilityKey)?.bindingSchema : genericBinding.value)
  const connectionSchema = (item: ConnectionBinding) =>
    schemaForContext(
      baseConnectionSchema(item),
      contextFor(capability(item.capabilityKey), item.configuration)
    )
  /** 连接与点位都声明的字段可继承；开启后从点位表单和必填校验中移除。 */
  const inheritanceKeys = (item: ThingBinding) => {
    const connection = connectionOf(item)
    if (!connection) return []
    const connectionProperties = connectionSchema(connection)?.properties || {}
    const bindingProperties = baseBindingSchema(item)?.properties || {}
    return Object.keys(connectionProperties).filter((key) => key in bindingProperties)
  }
  const isInheriting = (item: ThingBinding) =>
    item.configuration?.__inheritConnection === true && inheritanceKeys(item).length > 0
  const bindingSchema = (item: ThingBinding) => {
    const cap = capability(item.capabilityKey)
    // 传输方式取连接配置，映射模式取点位自身配置，两者不能混用。
    const context = contextFor(cap, connectionOf(item)?.configuration || item.configuration)
    const pruned = schemaForContext(baseBindingSchema(item), {
      ...context,
      mode: mappingMode(item)
    })
    return isInheriting(item) ? omitSchemaKeys(pruned, inheritanceKeys(item)) : pruned
  }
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
      things.value = (bindingPage.list || []).map((item) => {
        const thing: ThingDraft = {
          ...item,
          key: String(item.id),
          localConnectionKey: connections.value.find(
            (connection) => String(connection.id) === String(item.connectionBindingId)
          )?.key
        }
        normalizeGenericThing(thing)
        return thing
      })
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
    if (Object.keys(item.configuration).length) {
      try {
        await ElMessageBox.confirm(t('iotIngestion.changeProtocol'), t('iotIngestion.context'))
      } catch {
        return
      }
    }
    const affected = things.value.filter((thing) => thing.localConnectionKey === item.key)
    item.capabilityKey = key
    item.capabilityVersion = capability(key)?.version || null
    item.configuration = schemaDefaults(
      connectionSchema(item),
      capability(key)?.defaultConfig || {}
    )
    // 映射保留但按新协议重绑：清理新 Schema 不认识的字段，保留物模型与来源键。
    for (const thing of affected) {
      const previous = thing.configuration
      thing.capabilityKey = key
      thing.capabilityVersion = capability(key)?.version || null
      const allowed = Object.keys(bindingSchema(thing)?.properties || {})
      const kept: Record<string, unknown> = {}
      for (const [field, value] of Object.entries(previous)) {
        if (
          field === 'thingIdentifier' ||
          field === 'sourceNodeKey' ||
          field === 'mappingMode' ||
          allowed.includes(field)
        ) {
          kept[field] = value
        }
      }
      thing.configuration = schemaDefaults(bindingSchema(thing), kept)
      const mode = mappingMode(thing)
      // 新协议不支持旧模式时回退到它的默认模式，避免 hidden 字段把保存卡死。
      if (kept.mappingMode !== mode) thing.configuration.mappingMode = mode
      if (mode === 'device') delete thing.configuration.thingIdentifier
      if (mode === 'passthrough') {
        delete thing.configuration.thingIdentifier
        delete thing.configuration.sourceNodeKey
      }
      syncGenericMapping(thing)
    }
    if (affected.length) ElMessage.warning(t('iotIngestion.protocolRemapped'))
  }
  function setInheritConnection(thing: ThingDraft, enabled: boolean) {
    const connection = connectionOf(thing)
    if (!connection) return
    const keys = inheritanceKeys(thing)
    const next = { ...thing.configuration }
    if (enabled) {
      for (const key of keys) delete next[key]
      next.__inheritConnection = true
    } else {
      for (const key of keys) {
        const value = connection.configuration[key]
        if (value === undefined) delete next[key]
        else next[key] = JSON.parse(JSON.stringify(value))
      }
      delete next.__inheritConnection
    }
    thing.configuration = next
  }
  function useSampleMapping(thing: ThingDraft) {
    const sample = baseBindingSchema(thing)?.['x-sample-config']
    if (!sample) return
    const next = { ...thing.configuration }
    for (const [key, value] of Object.entries(sample)) {
      if (key === 'thingIdentifier' || key === 'sourceNodeKey') continue
      next[key] = JSON.parse(JSON.stringify(value))
    }
    delete next.__inheritConnection
    thing.configuration = next
    syncGenericMapping(thing)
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
    thing.configuration.mappingMode = mappingModes(thing)[0]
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
    syncGenericMapping(thing)
  }
  /**
   * 单属性必须有目标属性；批量模式由区间规则生成标识；
   * device 模式必须填来源设备键；passthrough 整包放行，靠物模型白名单筛属性。
   */
  const hasModel = (item: ThingBinding) => {
    const mode = mappingMode(item)
    if (mode === 'batch') return true
    if (mode === 'device') return Boolean(item.configuration?.sourceNodeKey)
    if (mode === 'passthrough') return true
    return Boolean(item.configuration?.thingIdentifier) || Boolean(item.thingModelId)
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
          hasModel(item) &&
          (mappingMode(item) !== 'batch' ||
            (Array.isArray(item.configuration.mappings) && item.configuration.mappings.length > 0)) &&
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
      for (const thing of things.value) syncGenericMapping(thing)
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
    selectableCapabilities,
    isSelectableCapability,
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
    bindingSample,
    bindingSampleEncoding,
    hasSampleMapping,
    previewConfiguration,
    previewContext,
    canDecode,
    capability,
    connectionSchema,
    bindingSchema,
    inheritanceKeys,
    isInheriting,
    setInheritConnection,
    mappingModes,
    mappingMode,
    setMappingMode,
    syncGenericMapping,
    useSampleMapping,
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
