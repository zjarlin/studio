import { computed, ref, toRaw, onBeforeUnmount, onMounted } from 'vue'
import { ElMessageBox } from 'element-plus'
import request from '@/config/axios'
import { serialDefaults } from './types'
import type { SimulatorConfiguration, SimulatorProtocol, SimulatorStatus, SimulatorReading } from './types'
export function useSimulator(id: string | number) {
  const prefix = '/iot/simulator/runtime', params = { id: String(id) }
  const get = <T>(path: string) => request.get<T>({ url: prefix + path, params })
  const post = <T>(path: string, data?: unknown) => request.post<T>({ url: prefix + path, params, data })
  const config = ref<SimulatorConfiguration>({ protocol: 's7', transport: 'cotp', serial: serialDefaults(), host: '127.0.0.1', port: 0, unitId: 1, points: [], actions: [], events: [], mqtt: { publishIntervalMillis: 1000, qos: 1, retained: true } })
  const protocols = ref<SimulatorProtocol[]>([]), revision = ref('0'), baseline = ref('')
  const status = ref<SimulatorStatus>({ state: 'STOPPED', values: {} }), readings = ref<SimulatorReading[]>([])
  const history = ref<{ id: string; kind: string; payload: unknown; observedAt: string }[]>([])
  const edits = ref<Record<string, unknown>>({}), busy = ref(false), error = ref('')
  const selected = computed(() => protocols.value.find(p => p.code === config.value.protocol))
  const running = computed(() => status.value.state === 'RUNNING')
  const dirty = computed(() => JSON.stringify(config.value) !== baseline.value)
  let timer: ReturnType<typeof setTimeout> | undefined, disposed = false
  async function operation<T>(action: () => Promise<T>): Promise<T> {
    busy.value = true; error.value = ''
    try { return await action() } catch (cause: any) { error.value = cause?.message || String(cause); throw cause } finally { busy.value = false }
  }
  function accept(value: { revision: string; configuration: SimulatorConfiguration | null }) {
    revision.value = value.revision
    if (value.configuration) {
      config.value = { ...value.configuration, serial: { ...serialDefaults(), ...value.configuration.serial } }
      config.value.transport ||= protocols.value.find(p => p.code === config.value.protocol)?.transports[0]
    }
    baseline.value = JSON.stringify(config.value)
    edits.value = Object.fromEntries(config.value.points.map(p => [p.identifier, p.value]))
  }
  async function refresh() { status.value = await get<SimulatorStatus>('/status') }
  async function logs() { history.value = await get<typeof history.value>('/history') }
  async function load() { await operation(async () => { protocols.value = await get<SimulatorProtocol[]>('/protocols'); accept(await get('/configuration')); await refresh(); await logs() }) }
  async function save() { await operation(async () => accept(await request.put({ url: prefix + '/configuration', params, data: { expectedRevision: revision.value, configuration: toRaw(config.value) } }))) }
  async function start() { await operation(async () => { status.value = await post<SimulatorStatus>('/start'); await logs() }) }
  async function stop() { await operation(async () => { status.value = await post<SimulatorStatus>('/stop'); await logs() }) }
  async function read() { readings.value = await post<SimulatorReading[]>('/read'); await refresh(); await logs() }
  async function write(key: string) { const result = await post<SimulatorReading[]>('/write', { [key]: edits.value[key] }); await read(); return result }
  async function update(key: string) { status.value = await post<SimulatorStatus>('/values', { [key]: edits.value[key] }); await logs() }
  async function beforeLeave() {
    if (!dirty.value) return true
    try { await ElMessageBox.confirm('离开将放弃未保存的模拟配置。', '未保存的配置', { confirmButtonText: '放弃修改', cancelButtonText: '继续编辑' }); return true } catch { return false }
  }
  async function poll() {
    if (disposed) return
    if (!busy.value && running.value) {
      try { await refresh() } catch (cause: any) { error.value = cause?.message || String(cause) }
    }
    if (!disposed) timer = setTimeout(poll, 2000)
  }
  onMounted(async () => { await load(); if (!disposed) timer = setTimeout(poll, 2000) })
  onBeforeUnmount(() => { disposed = true; clearTimeout(timer) })
  return { config, protocols, selected, status, readings, edits, history, running, dirty, busy, error, load, save, start, stop, read, write, update, operation, post, refresh, logs, beforeLeave }
}
