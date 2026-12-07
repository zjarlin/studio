import { computed, ref, watch, type Ref } from 'vue'
import type { AssemblyConfiguration, ConnectionConfiguration, PropertyConfiguration } from '../shared/types'
import { buildSlots, pointKeysOfConnection, slotScope } from './instanceScope.mjs'

/**
 * 接入页的实例状态：当前实例、未绑定数量、实例自己的点位归属、删除连接时的连带清理。
 *
 * 页面只负责「把哪块面板放在哪里」，这些判断（谁是当前实例、哪些点位属于它、
 * 删连接要连带清掉什么）都留在这里，避免散进模板和事件处理器。
 */
export function useAccessInstances(configuration: Ref<AssemblyConfiguration | undefined>) {
  const config = computed(() => configuration.value!)
  const activeSlot = ref('core')
  /** 首次渲染后不再自动切换实例，避免配置途中被抢焦点。 */
  const initialized = ref(false)
  const slots = computed(() => buildSlots(config.value))
  const unboundCount = computed(() => slots.value.filter((item) => !item.connectionId).length)
  const current = computed(
    () => slots.value.find((item) => item.slot === activeSlot.value) ?? slots.value[0]
  )
  const owns = computed(() => slotScope(current.value?.prefix ?? '', config.value.components))
  const currentConnection = computed(() => connectionOf(current.value?.connectionId))
  /**
   * 前缀已经对不上任何实例的遗留点位：单独列出，交给用户决定是否移除。
   *
   * 没有任何实例时 `scopes` 为空，`some()` 恒假 —— 于是**每一条**点位都算孤儿。
   * 这正是「装配里一个组件都没有，却留着点位」时该说的话（它们确实无主），
   * 所以空列表不需要特判。
   */
  const orphans = computed(() => {
    const scopes = slots.value.map((item) => slotScope(item.prefix, config.value.components))
    return config.value.properties.filter((point) => !scopes.some((scope) => scope(point.key)))
  })

  function connectionOf(id: string | null | undefined) {
    return id ? config.value.connections.find((item) => item.id === id) : undefined
  }

  function selectSlot(slot: string) {
    initialized.value = true
    activeSlot.value = slot
  }

  /**
   * 首次进入优先落在已接线的实例上：多数人进来就是改端点或地址。
   * 之后只在当前实例被删除（组件被取消装配）时回落，不主动跳转。
   *
   * 列表可能为空（没有任何组件实例，也没有存量本体）—— 新语义下这是正常状态，
   * 所以这里必须容忍 `slots[0]` 不存在：写 `(bound ?? slots[0]).slot` 会在空装配上
   * 抛 TypeError，整张接入页变成白屏。
   */
  watch(
    () => slots.value.map((item) => `${item.slot}:${item.connectionId ?? ''}`).join('|'),
    () => {
      const exists = slots.value.some((item) => item.slot === activeSlot.value)
      if (exists && initialized.value) return
      const bound = slots.value.find((item) => item.connectionId)
      const target = bound ?? slots.value[0]
      // 没有实例时保持空串：模板靠 `current` 为空渲染「还没有组件」的空态。
      activeSlot.value = target?.slot ?? ''
      initialized.value = true
    },
    { immediate: true }
  )

  /** 本体写 configuration.connectionId，组件实例写自己的 connectionId。 */
  function bindConnection(connectionId: string) {
    const value = config.value
    if (current.value.core) {
      value.connectionId = connectionId
      return
    }
    const target = value.components.find(
      (item) => `${item.key}.${item.instanceKey}` === current.value.slot
    )
    if (target) target.connectionId = connectionId
  }

  function updateConnection(next: ConnectionConfiguration) {
    const index = config.value.connections.findIndex((item) => item.id === next.id)
    if (index >= 0) config.value.connections[index] = next
  }

  /** 有多少个实例正在用这条连接：决定删除确认文案。草稿里的新连接还没有 id。 */
  function sharedCount(connectionId: string | undefined) {
    if (!connectionId) return 0
    return (
      config.value.components.filter((item) => item.connectionId === connectionId).length +
      (config.value.connectionId === connectionId ? 1 : 0)
    )
  }

  /** 删连接要连带解除绑定并清掉它名下的点位、动作和事件，否则会留下悬空引用。 */
  function removeConnectionById(target: ConnectionConfiguration) {
    const id = target.id
    if (!id) {
      config.value.connections = config.value.connections.filter((item) => item !== target)
      return
    }
    if (config.value.connectionId === id) config.value.connectionId = null
    config.value.components.forEach((component) => {
      if (component.connectionId === id) component.connectionId = null
    })
    const keys = new Set(pointKeysOfConnection(config.value.properties, id))
    config.value.properties = config.value.properties.filter((point) => !keys.has(point.key))
    config.value.actions = config.value.actions.filter((action) => action.connectionId !== id)
    config.value.events = config.value.events.filter((event) => event.connectionId !== id)
    config.value.connections = config.value.connections.filter((item) => item.id !== id)
  }

  function removeOrphan(point: PropertyConfiguration) {
    config.value.properties = config.value.properties.filter((item) => item !== point)
  }

  return {
    config,
    slots,
    activeSlot,
    current,
    owns,
    unboundCount,
    currentConnection,
    orphans,
    connectionOf,
    selectSlot,
    bindConnection,
    updateConnection,
    sharedCount,
    removeConnectionById,
    removeOrphan
  }
}
