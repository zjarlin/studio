import { computed, onBeforeUnmount, ref } from 'vue'
import type { AssemblyContext } from '../shared/useAssembly'
import type {
  AssemblyConfiguration,
  ComponentProtocol,
  ConnectionConfiguration,
  PropertySample
} from '../shared/types'

/**
 * 待接入对象：本体（slot 为空时用 `core`）或某个组件实例（`组件键.实例键`）。
 * 本体与组件实例共用同一套连接向导，避免为单体资产再造一路“虚拟组件”。
 */
export interface ConnectionSlot {
  slot: string
  title: string
  protocol: ComponentProtocol
  connectionId?: string | null
  core: boolean
}

/** 向导和普通连接编辑共用装配草稿、保存入口及修订。 */
export function useConnectionSetup(context: AssemblyContext) {
  const stage = ref<'configure' | 'review' | 'saved'>('configure')
  const visible = ref(false)
  const slots = ref<ConnectionSlot[]>([])
  const existing = ref<ConnectionConfiguration[]>([])
  const samples = ref<PropertySample[]>([])
  const error = ref('')
  const reading = ref(false)
  let original: AssemblyConfiguration | undefined
  let revision = ''
  let readToken = 0
  onBeforeUnmount(() => {
    readToken++
  })
  const dirty = computed(() => visible.value && stage.value !== 'saved')
  /** @param only 只给这些槽位接线（接入页按实例新建连接时使用）。 */
  async function open(only?: string[]) {
    const config = context.configuration.value
    if (!config) return
    original = JSON.parse(JSON.stringify(config))
    revision = context.view.value?.revision || ''
    const pending: ConnectionSlot[] = []
    if (config.protocol) {
      pending.push({
        slot: 'core',
        title: '本体',
        protocol: config.protocol,
        connectionId: config.connectionId,
        core: true
      })
    }
    config.components
      .filter((component) => component.protocol)
      .forEach((component) => {
        pending.push({
          slot: `${component.key}.${component.instanceKey}`,
          title: component.title || `${component.key}.${component.instanceKey}`,
          protocol: component.protocol!,
          connectionId: component.connectionId,
          core: false
        })
      })
    slots.value = pending
      .filter((slot) => !slot.connectionId)
      .filter((slot) => !only || only.includes(slot.slot))
    stage.value = 'configure'
    samples.value = []
    error.value = ''
    visible.value = true
    existing.value = config.connections
    try {
      existing.value = await context.get<ConnectionConfiguration[]>('/connections')
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }
  function configure(slot: string, connection: ConnectionConfiguration) {
    const config = context.configuration.value
    if (!config) return
    if (!config.connections.some((item) => item.id === connection.id))
      config.connections.push(connection)
    if (slot === 'core') {
      config.connectionId = connection.id
    } else {
      const component = config.components.find((item) => `${item.key}.${item.instanceKey}` === slot)
      if (!component) return
      component.connectionId = connection.id
    }
    stage.value = 'review'
  }
  function saved() {
    if (visible.value && stage.value === 'review') stage.value = 'saved'
  }
  function close() {
    readToken++
    if (stage.value !== 'saved' && original) {
      const unchanged = context.view.value?.revision === revision
      context.configuration.value = JSON.parse(
        JSON.stringify(unchanged ? original : context.view.value?.configuration)
      )
    }
    reset()
  }
  function reset() {
    readToken++
    visible.value = false
    reading.value = false
    original = undefined
  }
  async function read(slot: string) {
    if (context.dirty.value) return
    const token = ++readToken
    reading.value = true
    error.value = ''
    try {
      const result = await context.post<PropertySample[]>(
        `/read?component=${encodeURIComponent(slot)}`
      )
      if (token === readToken) samples.value = result
    } catch (cause) {
      if (token === readToken) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      if (token === readToken) reading.value = false
    }
  }
  return {
    stage,
    visible,
    slots,
    existing,
    samples,
    error,
    reading,
    dirty,
    open,
    configure,
    saved,
    close,
    reset,
    read
  }
}
