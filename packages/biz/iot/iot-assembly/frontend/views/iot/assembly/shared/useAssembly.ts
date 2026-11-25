import { computed, ref, toRaw } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { WorkspaceOwner } from '@ui-kit/components/high-level/detail-workspace-panel/registry'
import {
  IotAssemblyService,
  IotComponentLibraryService,
  type AssemblyConfiguration,
  type AssemblyHistoryQuery,
  type AssemblyModelQuery,
  type AssemblyOperationInput,
  type AssemblyOperationKind,
  type AssemblyTarget,
  type AssemblyView,
  type ModelDocument,
  type DriverDescriptor,
  type Affordance,
  type ComponentDefinition
} from '../../../../../shared/index.ts'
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
  const kind: AssemblyTarget['kind'] = owner.modelCode === 'iotProduct' ? 'product' : 'device'
  const target: AssemblyTarget = { kind, id: String(owner.id) }
  // 页面只拿 token：传输（宿主 API / 内存桩 / 演示数据）由装配决定。
  const service = useService(IotAssemblyService)
  const busy = ref(false)
  const view = ref<AssemblyView>()
  const configuration = ref<AssemblyConfiguration>()
  /** 已知模型：只增不减，供已选模型与 affordance 解析文档用。 */
  const models = ref<ModelDocument[]>([])
  /** 下拉选项池：load 时是整库，搜索时收窄成搜索结果 + 当前已选项。 */
  const modelOptions = ref<ModelDocument[]>([])
  const drivers = ref<DriverDescriptor[]>([])
  const describe = () => service.describe(target)
  /** 有效物模型：本体字段 + 各组件实例字段（`组件键.实例键.` 前缀）的并集文档。 */
  const effectiveModel = () => service.effectiveModel(target)
  function accept(value: AssemblyView) {
    // 宿主把 Long 值序列化成字符串以保护 ID；时长则是有界数值。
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
      const { assembly, models: documents, drivers: capabilities } = await service.load(target)
      models.value = documents
      modelOptions.value = documents
      drivers.value = capabilities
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
      accept(await service.save(target, data, enabled))
    } finally { busy.value = false }
  }
  /**
   * 模型库是租户级共享的，别的产品发布的模型在这里也能检索到；按关键词走服务端过滤，
   * 避免把上千个版本一次性灌进下拉。只保留最后一次请求的结果，防止旧响应覆盖新输入。
   */
  let modelSearchToken = 0
  async function searchModels(keyword: string) {
    const token = ++modelSearchToken
    const found = await service.listModels(target, modelSearchParams(keyword) as AssemblyModelQuery)
    if (token !== modelSearchToken) return
    // 选项池换成搜索结果：搜索的意义就是收窄候选，合并回去等于没过滤。
    // 当前装配已选中的模型必须并回，否则它们会从选项里消失、显示成裸 id。
    models.value = mergeModels(models.value, found)
    modelOptions.value = modelOptionsAfterSearch(found, selectedModels())
  }

  /** 物模型库列表：关键词/最新版/条数由调用方声明，服务端过滤。 */
  const listModels = (query: AssemblyModelQuery = {}) => service.listModels(target, query)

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
  async function stop() { accept(await service.stop(target)) }
  async function applyProduct(productId: string) {
    accept(await service.applyProduct(target, productId, configuration.value?.expectedRevision))
  }
  async function publish(key: string, document: string) {
    const result = await service.publishModel(target, key, document)
    models.value = [...models.value, result]
    modelOptions.value = [...modelOptions.value, result]
    return result
  }
  async function removeModel(id: string) {
    await service.removeModel(target, id)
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
  const listComponents = (keyword?: string): Promise<ComponentDefinition[]> =>
    useService(IotComponentLibraryService).list(keyword)

  /**
   * 采集面板要的那几个只读端点包成具名方法，而不是把 HTTP 动词漏到页面：
   * 页面写 `context.latest()`，不写 `context.get('/latest')`——后者等于让页面
   * 自己拼端点，换数据传输方式就要改页面。
   */
  const latest = () => service.latest(target)
  const status = () => service.status(target)
  const operations = () => service.operations(target)
  const events = (after?: string) => service.events(target, after)
  const history = (query: AssemblyHistoryQuery) => service.history(target, query)
  const readPoints = (component?: string) => service.readPoints(target, component)
  const listConnections = () => service.listConnections(target)
  /** 机型下拉：套用成套清单时选择来源产品。 */
  const productOptions = () => service.productOptions()
  const operate = (kind: AssemblyOperationKind, input: AssemblyOperationInput) =>
    kind === 'write' ? service.write(target, input) : service.invoke(target, input)

  const dirty = computed(() => JSON.stringify(configuration.value) !== JSON.stringify(view.value?.configuration))
  return {
    kind, owner, target, busy, view, configuration, models, modelOptions, drivers, affordances, dirty,
    load, save, stop, applyProduct, publish, removeModel, searchModels, listModels, describe, effectiveModel, listComponents,
    latest, status, operations, events, history, readPoints, listConnections, productOptions, operate
  }
}

export type AssemblyContext = ReturnType<typeof useAssembly>
