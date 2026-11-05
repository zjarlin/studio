import { computed, onBeforeUnmount, ref } from 'vue'
import type { AssemblyContext } from './useAssembly'
import type {
  AssemblyConfiguration,
  ComponentInstance,
  ConnectionConfiguration,
  PropertySample
} from './types'

/** 向导和普通连接编辑共用装配草稿、保存入口及修订。 */
export function useConnectionSetup(context: AssemblyContext) {
  const stage = ref<'configure' | 'review' | 'saved'>('configure')
  const visible = ref(false)
  const components = ref<ComponentInstance[]>([])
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
  async function open() {
    const config = context.configuration.value
    if (!config) return
    original = JSON.parse(JSON.stringify(config))
    revision = context.view.value?.revision || ''
    components.value = config.components.filter((component) => !component.connectionId)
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
    const component = config?.components.find((item) => `${item.key}.${item.instanceKey}` === slot)
    if (!config || !component?.protocol) return
    if (!config.connections.some((item) => item.id === connection.id))
      config.connections.push(connection)
    component.connectionId = connection.id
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
    components,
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
