import type { SimulatorProtocol } from '../simulator/types'
import { computed, ref, toRaw } from 'vue'
import request from '@/config/axios'
import type { WorkspaceOwner } from '@/components/DetailWorkspacePanel/registry'
import type { AssemblyConfiguration, AssemblyView, ModelDocument, DriverDescriptor, Affordance } from './types'

export function useAssembly(owner: WorkspaceOwner) {
  const kind = owner.modelCode === 'iotProduct' ? 'product' : 'device'
  const prefix = `/iot/${kind}/assembly`
  const params = { id: String(owner.id) }
  const busy = ref(false)
  const view = ref<AssemblyView>()
  const configuration = ref<AssemblyConfiguration>()
  const models = ref<ModelDocument[]>([])
  const drivers = ref<DriverDescriptor[]>([])
  const simulators = ref<SimulatorProtocol[]>([])
  const get = <T>(path: string, query = {}) => request.get<T>({ url: prefix + path, params: { ...params, ...query } })
  const post = <T>(path: string, data?: unknown) => request.post<T>({ url: prefix + path, params, data })
  const describe = () => request.download<Blob>({ url: prefix + '/description', params })
  function accept(value: AssemblyView) {
    // The host serializes Long values as strings to protect IDs. Durations are bounded numbers.
    value.configuration.connections.forEach((c) => { c.timeoutMillis = Number(c.timeoutMillis); c.intervalMillis = Number(c.intervalMillis) })
    value.configuration.properties.forEach((p) => { p.quadratic = Number(p.quadratic ?? 0); p.scale = Number(p.scale ?? 1); p.offset = Number(p.offset ?? 0) })
    value.configuration.actions.forEach((a) => a.steps.forEach((step) => { step.timeoutMillis = Number(step.timeoutMillis); step.delayMillis = Number(step.delayMillis) }))
    value.configuration.events.forEach((event) => { event.intervalMillis = Number(event.intervalMillis) })
    view.value = value
    configuration.value = structuredClone(value.configuration)
    const all = new Map(models.value.map((model) => [model.id, model]))
    value.models.forEach((model) => all.set(model.id, model))
    models.value = [...all.values()]
  }
  async function load() {
    busy.value = true
    try {
      const [assembly, documents, capabilities] = await Promise.all([
        get<AssemblyView>(''), get<ModelDocument[]>('/models'),
        get<{ drivers: DriverDescriptor[]; simulators: typeof simulators.value }>('/capabilities')
      ])
      models.value = documents
      drivers.value = capabilities.drivers
      simulators.value = capabilities.simulators
      accept(assembly)
    } finally { busy.value = false }
  }
  async function save(enabled = configuration.value?.enabled ?? false) {
    if (!configuration.value) return
    busy.value = true
    try {
      const data = { ...structuredClone(toRaw(configuration.value)), enabled }
      data.modelId = data.modelId || undefined
      data.productId = data.productId || undefined
      data.properties = data.properties.map((p) => ({ ...p, readAddress: p.readAddress?.trim() || undefined, writeAddress: p.writeAddress?.trim() || undefined }))
      data.actions = data.actions.map((a) => ({ ...a, steps: a.steps.map((step) => ({ ...step, inputKey: step.inputKey?.trim() || undefined })) }))
      accept(await request.put<AssemblyView>({ url: prefix, params, data }))
    } finally { busy.value = false }
  }
  async function stop() { accept(await post<AssemblyView>('/stop')) }
  async function applyProduct(productId: string) {
    accept(await post<AssemblyView>('/apply-product', { productId, expectedRevision: configuration.value?.expectedRevision }))
  }
  async function publish(key: string, document: string) {
    const result = await post<ModelDocument>('/models', { key, document })
    models.value = [...models.value, result]
    return result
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
  const dirty = computed(() => JSON.stringify(configuration.value) !== JSON.stringify(view.value?.configuration))
  return { kind, busy, view, configuration, models, drivers, simulators, affordances, dirty, load, save, stop, applyProduct, publish, get, post, describe }
}

export type AssemblyContext = ReturnType<typeof useAssembly>
