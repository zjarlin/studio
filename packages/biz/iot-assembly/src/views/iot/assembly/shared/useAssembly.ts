import { computed, ref, toRaw } from 'vue'
import request from '@ui-kit/http'
import type { WorkspaceOwner } from '@ui-kit/components/DetailWorkspacePanel/registry'
import type { AssemblyConfiguration, AssemblyView, ModelDocument, DriverDescriptor, Affordance, ComponentDefinition } from './types'
import { mergeModels, modelOptionsAfterSearch, modelSearchParams } from '../thing-model/modelLibrary.mjs'

/**
 * 装配草稿是 HTTP JSON 的镜像，但页面会把响应式代理写回嵌套字段：
 * `filter()` 或 `v-model` 回写得到的新数组里仍带着 reactive 元素，
 * 而 `toRaw()` 只解最外层，`structuredClone` 遇到 Proxy 会抛
 * "Failed to execute 'structuredClone': #<Object> could not be cloned"。
 * 统一用 JSON 快照得到纯数据，口径与 dirty 比较、最终发给后端的序列化一致。
 */
const snapshot = <T>(value: T): T => JSON.parse(JSON.stringify(toRaw(value))) as T

export function useAssembly(owner: WorkspaceOwner) {
  const kind = owner.modelCode === 'iotProduct' ? 'product' : 'device'
  const prefix = `/iot/${kind}/assembly`
  const params = { id: String(owner.id) }
  const busy = ref(false)
  const view = ref<AssemblyView>()
  const configuration = ref<AssemblyConfiguration>()
  /** 已知模型：只增不减，供已选模型与 affordance 解析文档用。 */
  const models = ref<ModelDocument[]>([])
  /** 下拉选项池：load 时是整库，搜索时收窄成搜索结果 + 当前已选项。 */
  const modelOptions = ref<ModelDocument[]>([])
  const drivers = ref<DriverDescriptor[]>([])
  const get = <T>(path: string, query = {}) => request.get<T>({ url: prefix + path, params: { ...params, ...query } })
  const post = <T>(path: string, data?: unknown) => request.post<T>({ url: prefix + path, params, data })
  const describe = () => request.download<Blob>({ url: prefix + '/description', params })
  /** 有效物模型：本体字段 + 各组件实例字段（`组件键.实例键.` 前缀）的并集文档。 */
  const effectiveModel = async () => (await get<{ document: string }>('/effective-model')).document
  function accept(value: AssemblyView) {
    // The host serializes Long values as strings to protect IDs. Durations are bounded numbers.
    value.configuration.connections.forEach((c) => { c.timeoutMillis = Number(c.timeoutMillis); c.intervalMillis = Number(c.intervalMillis) })
    // 历史保存精度（白皮书 §5.2.5）：留空表示不压缩，不能把空值强制转换。
    value.configuration.properties.forEach((p) => {
      p.quadratic = Number(p.quadratic ?? 0); p.scale = Number(p.scale ?? 1); p.offset = Number(p.offset ?? 0)
      p.historyPrecision = p.historyPrecision === null || p.historyPrecision === undefined ? null : Number(p.historyPrecision)
    })
    value.configuration.actions.forEach((a) => a.steps.forEach((step) => { step.timeoutMillis = Number(step.timeoutMillis); step.delayMillis = Number(step.delayMillis) }))
    value.configuration.events.forEach((event) => { event.intervalMillis = Number(event.intervalMillis) })
    view.value = value
    configuration.value = snapshot(value.configuration)
    models.value = mergeModels(models.value, value.models)
    modelOptions.value = mergeModels(modelOptions.value, value.models)
  }
  async function load() {
    busy.value = true
    try {
      const [assembly, documents, capabilities] = await Promise.all([
        get<AssemblyView>(''), get<ModelDocument[]>('/models'),
        get<{ drivers: DriverDescriptor[] }>('/capabilities')
      ])
      models.value = documents
      modelOptions.value = documents
      drivers.value = capabilities.drivers
      accept(assembly)
    } finally { busy.value = false }
  }
  async function save(enabled = configuration.value?.enabled ?? false) {
    if (!configuration.value) return
    busy.value = true
    try {
      const data = { ...snapshot(configuration.value), enabled }
      data.modelId = data.modelId || undefined
      data.productId = data.productId || undefined
      data.properties = data.properties.map((p) => ({ ...p, readAddress: p.readAddress?.trim() || undefined, writeAddress: p.writeAddress?.trim() || undefined }))
      data.actions = data.actions.map((a) => ({ ...a, steps: a.steps.map((step) => ({ ...step, inputKey: step.inputKey?.trim() || undefined })) }))
      accept(await request.put<AssemblyView>({ url: prefix, params, data }))
    } finally { busy.value = false }
  }
  /**
   * 模型库是租户级共享的，别的产品发布的模型在这里也能检索到；按关键词走服务端过滤，
   * 避免把上千个版本一次性灌进下拉。只保留最后一次请求的结果，防止旧响应覆盖新输入。
   */
  let modelSearchToken = 0
  async function searchModels(keyword: string) {
    const token = ++modelSearchToken
    const found = await get<ModelDocument[]>('/models', modelSearchParams(keyword))
    if (token !== modelSearchToken) return
    // 选项池换成搜索结果：搜索的意义就是收窄候选，合并回去等于没过滤。
    // 当前装配已选中的模型必须并回，否则它们会从选项里消失、显示成裸 id。
    models.value = mergeModels(models.value, found)
    modelOptions.value = modelOptionsAfterSearch(found, selectedModels())
  }

  /** 当前装配引用到的模型版本（主模型 + 各组件），搜索后需要保住在选项里。 */
  function selectedModels() {
    const config = configuration.value
    if (!config) return []
    const ids = [config.modelId, ...config.components.map((component) => component.modelId)]
    return ids
      .filter((id): id is string => Boolean(id))
      .map((id) => models.value.find((model) => model.id === id))
      .filter((model): model is ModelDocument => Boolean(model))
  }
  async function stop() { accept(await post<AssemblyView>('/stop')) }
  async function applyProduct(productId: string) {
    accept(await post<AssemblyView>('/apply-product', { productId, expectedRevision: configuration.value?.expectedRevision }))
  }
  async function publish(key: string, document: string) {
    const result = await post<ModelDocument>('/models', { key, document })
    models.value = [...models.value, result]
    modelOptions.value = [...modelOptions.value, result]
    return result
  }
  async function removeModel(id: string) {
    await request.delete({ url: `${prefix}/models/${encodeURIComponent(id)}`, params })
    models.value = models.value.filter(model => model.id !== id)
    modelOptions.value = modelOptions.value.filter(model => model.id !== id)
  }
  const affordances = computed<Affordance[]>(() => {
    const config = configuration.value
    if (!config) return []
    const instances = [{ modelId: config.modelId, prefix: '' }, ...config.components.map((c) => ({ modelId: c.modelId, prefix: `${c.key}.${c.instanceKey}.` }))]
    return instances.flatMap(({ modelId, prefix }) => {
      const model = models.value.find((m) => m.id === modelId)
      if (!model) return []
      const document = JSON.parse(model.document)
      return (['properties', 'actions', 'events'] as const).flatMap((section, index) =>
        Object.entries(document[section] || {}).map(([key, schema]) => ({
          key: prefix + key, title: (schema as any).title || key,
          kind: (['PROPERTY', 'ACTION', 'EVENT'] as const)[index], schema: schema as Record<string, any>
        })))
    })
  })
  /**
   * 组件库是租户级共享的：组件 = 一种协议 + 一个物模型，不挂在当前产品/设备下，
   * 所以走 `/iot/component` 而不是装配前缀。
   */
  const listComponents = (keyword?: string) =>
    request.get<ComponentDefinition[]>({ url: '/iot/component', params: { keyword } })

  const dirty = computed(() => JSON.stringify(configuration.value) !== JSON.stringify(view.value?.configuration))
  return { kind, owner, busy, view, configuration, models, modelOptions, drivers, affordances, dirty, load, save, stop, applyProduct, publish, removeModel, searchModels, get, post, describe, effectiveModel, listComponents }
}

export type AssemblyContext = ReturnType<typeof useAssembly>
