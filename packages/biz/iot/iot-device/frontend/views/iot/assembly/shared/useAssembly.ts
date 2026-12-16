import { computed, ref } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { WorkspaceOwner } from '@zjarlin/ui-compose/detail-workspace-panel/registry'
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
  type ComponentDefinition,
  type DeviceOptionView
} from '../../../../../shared/assembly.ts'
import { IotComputedPointService } from '../../../../../shared/computed-point-service.ts'
import type { ComputedPointRow } from '../../../../../shared/computed-point.ts'
import { mergeModels, modelOptionsAfterSearch, modelSearchParams } from '../thing-model/modelLibrary.mjs'
import { PRIVATE_MODEL_SECTIONS, sectionsOf } from '../../../../../shared/private-model.ts'
import { assemblySaveDraft, snapshotAssembly } from './assemblyDraft.ts'

export function useAssembly(owner: WorkspaceOwner) {
  const kind: AssemblyTarget['kind'] = owner.modelCode === 'iotProduct' ? 'product' : 'device'
  const target: AssemblyTarget = { kind, id: String(owner.id) }
  // 页面只拿 token：传输（宿主 API / 内存桩 / 演示数据）由装配决定。
  const service = useService(IotAssemblyService)
  const computedService = useService(IotComputedPointService)
  const busy = ref(false)
  const view = ref<AssemblyView>()
  const configuration = ref<AssemblyConfiguration>()
  /** 已知模型：只增不减，供已选模型与 affordance 解析文档用。 */
  const models = ref<ModelDocument[]>([])
  /** 下拉选项池：load 时是整库，搜索时收窄成搜索结果 + 当前已选项。 */
  const modelOptions = ref<ModelDocument[]>([])
  const drivers = ref<DriverDescriptor[]>([])
  /**
   * 计算点位清单：它们**不在物模型里**，所以 `affordances` 查不到，实时/历史表只能退回
   * 显示点位键（`actualTemp` 而不是「实际温度」）。这里按设备把名称/单位取回来，供展示层兜底。
   *
   * 取值失败只是少了个显示名，不该让采集面板整块报错，所以吞掉异常、留空清单。
   */
  const computedPoints = ref<ComputedPointRow[]>([])
  let computedPointsToken = 0
  async function reloadComputedPoints() {
    if (kind !== 'device') { computedPoints.value = []; return }
    const token = ++computedPointsToken
    try {
      const page = await computedService.page(target.id, { pageNo: 1, pageSize: 200 })
      if (token === computedPointsToken) computedPoints.value = [...page.list]
    } catch {
      if (token === computedPointsToken) computedPoints.value = []
    }
  }
  /** 按点位键取计算点定义（找不到就是普通测点/未配置）。 */
  const computedPoint = (key: string) => computedPoints.value.find((point) => point.key === key)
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
    configuration.value = snapshotAssembly(value.configuration)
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
      await reloadComputedPoints()
    } finally { busy.value = false }
  }
  async function save(enabled = configuration.value?.enabled ?? false) {
    if (!configuration.value) return
    busy.value = true
    try {
      accept(await service.save(target, assemblySaveDraft(configuration.value, enabled), enabled))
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
  /**
   * 有效能力清单（实时数据、历史点名、接入点位表、动作/事件绑定都按它渲染）。
   *
   * 三段来源，顺序即页面里的顺序：
   *   1. 本体模型（`config.modelId`），键不带前缀；
   *   2. **私有能力**（`config.privateModel`），同样不带前缀 —— 它与本体模型同处
   *      一个命名空间，下游（点位键、告警、组态）不该区分两者；
   *   3. 各组件实例，键带 `组件键.实例键.` 前缀。
   *
   * 私有能力直接读 `config.privateModel` 而不是等一次 `effective-model` 请求：
   * 它是草稿的一部分，用户新加一条私有属性、还没保存时，接入页的点位表就该有这一行。
   * 解析/合并的判据只有一份（`shared/private-model.ts`），后端走的是同一个函数。
   */
  const affordances = computed<Affordance[]>(() => {
    const config = configuration.value
    if (!config) return []
    const core = sectionsOf(coreDocument.value)
    const priv = sectionsOf(config.privateModel ?? null)
    const sources: { key: string; title: string; kind: Affordance['kind']; schema: Record<string, any> }[] = []
    for (const section of PRIVATE_MODEL_SECTIONS) {
      // 本体在前、私有在后：同键时私有那份覆盖，与 `composeCoreSections()` 一致。
      const merged = { ...core[section], ...priv[section] }
      const kind = (section === 'properties' ? 'PROPERTY' : section === 'actions' ? 'ACTION' : 'EVENT') as Affordance['kind']
      for (const [key, schema] of Object.entries(merged)) {
        sources.push({ key, title: typeof schema.title === 'string' && schema.title ? schema.title : key, kind, schema })
      }
    }
    const components = config.components.flatMap((component) => {
      const model = models.value.find((m) => m.id === component.modelId)
      if (!model) return []
      const document = sectionsOf(model.document)
      const prefix = `${component.key}.${component.instanceKey}.`
      return PRIVATE_MODEL_SECTIONS.flatMap((section) => {
        const kind = (section === 'properties' ? 'PROPERTY' : section === 'actions' ? 'ACTION' : 'EVENT') as Affordance['kind']
        return Object.entries(document[section]).map(([key, schema]) => ({
          key: prefix + key,
          title: typeof schema.title === 'string' && schema.title ? schema.title : key,
          kind,
          schema,
        }))
      })
    })
    return [...sources, ...components]
  })

  /** 本体模型文档（私有能力合并前的底稿）；模型未加载时为空。 */
  const coreDocument = computed(() => {
    const id = configuration.value?.modelId
    if (id === undefined || id === null) return undefined
    return models.value.find((model) => model.id === id)?.document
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
  const browseEventTypes = (connectionId: string) => service.browseEventTypes(target, connectionId)
  /** 机型下拉：套用成套清单时选择来源产品。 */
  const productOptions = () => service.productOptions()
  /** 从别的设备拷贝：来源候选 + 只读读取那一台的装配。 */
  const deviceOptions = (keyword?: string): Promise<DeviceOptionView[]> =>
    service.deviceOptions(keyword)
  const sourceAssembly = (id: string) => service.loadAssembly({ kind: 'device', id })

  /**
   * 用一份新草稿替换当前编辑中的装配（拷贝的结果）。
   *
   * 只改草稿、不直接保存：`expectedRevision` 仍是**本设备**的，保存走顶部那个按钮，
   * 乐观锁与整图重建仍然是同一条路径。`models` 要补上来源引用的模型文档 ——
   * 否则「有效物模型」与接入页的属性清单会因为找不到模型而变空，而数据其实是对的。
   */
  function adopt(next: AssemblyConfiguration, extraModels: ModelDocument[] = []) {
    models.value = mergeModels(models.value, extraModels)
    modelOptions.value = mergeModels(modelOptions.value, extraModels)
    configuration.value = snapshotAssembly(next)
  }
  const operate = (kind: AssemblyOperationKind, input: AssemblyOperationInput) =>
    kind === 'write' ? service.write(target, input) : service.invoke(target, input)

  const dirty = computed(() => JSON.stringify(configuration.value) !== JSON.stringify(view.value?.configuration))
  return {
    kind, owner, target, busy, view, configuration, models, modelOptions, drivers, affordances,
    computedPoints, computedPoint, reloadComputedPoints, dirty,
    load, save, stop, applyProduct, publish, removeModel, searchModels, listModels, describe, effectiveModel, listComponents,
    latest, status, operations, events, history, readPoints, listConnections, browseEventTypes, productOptions, operate,
    deviceOptions, sourceAssembly, adopt
  }
}

export type AssemblyContext = ReturnType<typeof useAssembly>
