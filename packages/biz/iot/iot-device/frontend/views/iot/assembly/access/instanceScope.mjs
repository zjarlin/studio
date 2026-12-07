/**
 * 接入页的实例视角：把装配拆成「本体 + 各组件实例」。
 *
 * 装配数据里点位、动作、事件都是扁平数组，靠键前缀区分归属：
 * - 本体：键不带任何组件前缀；
 * - 组件实例：键以 `组件键.实例键.` 开头。
 *
 * 页签按实例分组，而不是按「连接 / 点位」两个工序分组，这样组件再多也只是
 * 列表里多一行，不会多出一个页签。
 */

/** 组件实例的唯一槽位键：`组件键.实例键`。 */
export function slotKey(component) {
  return `${component.key}.${component.instanceKey}`
}

/** 组件实例的点位键前缀。 */
export function slotPrefix(component) {
  return `${slotKey(component)}.`
}

/** 指定实例的归属判定；本体（prefix 为空）需要排除所有组件前缀。 */
export function slotScope(prefix, components = []) {
  if (prefix) return (key) => String(key).startsWith(prefix)
  const prefixes = components.map((component) => slotPrefix(component))
  return (key) => !prefixes.some((item) => String(key).startsWith(item))
}

/**
 * 本体槽位是否有内容可绑。
 *
 * 新语义下能力只能来自组件（`docs/features/iot-asset-ux-review/README.md` 专题二），
 * 本体模型与本体协议已经收归组件库。存量装配还带着这两段时，「本体」仍然是真实的接入对象；
 * 迁移完就只剩组件实例 —— 这时再渲染一个点进去什么都没有的空槽位，是在给用户看一个假选项。
 *
 * 判据只看「有没有东西可绑」：本体协议（点位模板的来源）或本体连接（已接线）。
 * `modelId` 不算 —— 物模型本身不产生点位，没有协议与连接时它绑不了任何东西。
 */
export function hasCoreSlot(configuration) {
  if (!configuration) return false
  if (configuration.protocol) return true
  return Boolean(configuration.connectionId)
}

/**
 * 接入页左侧的实例列表。
 * 组件按装配顺序排列；本体只在还留着本体协议或本体连接时出现（见 {@link hasCoreSlot}）。
 */
export function buildSlots(configuration) {
  const components = configuration?.components ?? []
  const slots = hasCoreSlot(configuration)
    ? [
        {
          slot: 'core',
          prefix: '',
          title: '本体',
          subtitle: '设备自身',
          core: true,
          protocol: configuration.protocol ?? null,
          connectionId: configuration.connectionId ?? null
        }
      ]
    : []
  components.forEach((component) => {
    slots.push({
      slot: slotKey(component),
      prefix: slotPrefix(component),
      title: component.title || slotKey(component),
      subtitle: slotKey(component),
      core: false,
      protocol: component.protocol ?? null,
      connectionId: component.connectionId ?? null
    })
  })
  return slots
}

/** 某个实例自己的点位绑定（不修改入参）。 */
export function pointsFor(properties, prefix, components = []) {
  const scope = slotScope(prefix, components)
  return (properties ?? []).filter((property) => scope(property.key))
}

/** 找出属于某个连接的点位键，供删除连接时一并清理。 */
export function pointKeysOfConnection(properties, connectionId) {
  return (properties ?? [])
    .filter((property) => property?.connectionId === connectionId)
    .map((property) => property.key)
}
