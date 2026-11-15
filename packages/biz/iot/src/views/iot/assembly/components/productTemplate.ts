import type {
  AssemblyConfiguration,
  ComponentProtocol,
  ComponentProperty,
  PropertyConfiguration
} from '../shared/types'

/**
 * 把旧的现场映射收敛成协议模板：
 * - 本体点位（不带组件前缀）归本体协议；
 * - 组件点位归对应组件协议。
 *
 * 只转换归属和协议唯一的属性；现场地址、凭据以及不支持的映射不进入模板。
 * 不会为了「有协议可配」虚构一个 base 组件 —— 单体资产的本体就是它自己。
 */
export function productTemplate(source: AssemblyConfiguration) {
  const configuration: AssemblyConfiguration = JSON.parse(JSON.stringify(source))
  const components = configuration.components
  let mapped = 0

  /** 同一批点位必须来自同一条连接，且驱动与协议一致，才可能收敛成一个模板。 */
  function template(points: PropertyConfiguration[], prefix: string): ComponentProtocol | undefined {
    const connections = points.map((point) =>
      source.connections.find((connection) => connection.id === point.connectionId)
    )
    const first = connections[0]
    if (
      !first ||
      connections.some(
        (connection) =>
          connection?.driverId !== first.driverId || connection?.protocolCode !== first.protocolCode
      )
    )
      return undefined
    const properties: ComponentProperty[] = []
    for (const point of points) {
      if (
        point.quadratic ||
        point.historyPrecision != null ||
        Object.keys(point.parameters || {}).length ||
        (point.pointType && point.pointType !== 'NUMERIC')
      )
        continue
      properties.push({
        key: prefix ? point.key.slice(prefix.length) : point.key,
        readAddress: point.readAddress,
        writeAddress: point.writeAddress,
        scale: point.scale,
        offset: point.offset
      })
    }
    return { driverId: first.driverId, protocolCode: first.protocolCode, properties }
  }

  for (const component of components) {
    component.connectionId = null
    if (component.protocol) continue
    const prefix = `${component.key}.${component.instanceKey}.`
    const profile = template(
      source.properties.filter((point) => point.key.startsWith(prefix)),
      prefix
    )
    if (!profile) continue
    component.protocol = profile
    mapped += profile.properties.length
  }

  const prefixes = components.map((component) => `${component.key}.${component.instanceKey}.`)
  const rootPoints = source.properties.filter((point) =>
    prefixes.every((prefix) => !point.key.startsWith(prefix))
  )
  if (!configuration.protocol && source.modelId && rootPoints.length) {
    const profile = template(rootPoints, '')
    if (profile) {
      configuration.protocol = profile
      mapped += profile.properties.length
    }
  }

  configuration.connectionId = null
  configuration.connections = []
  configuration.properties = []
  configuration.actions = []
  configuration.events = []
  configuration.enabled = false
  return {
    configuration,
    mapped,
    reset: source.properties.length - mapped + source.actions.length + source.events.length
  }
}
