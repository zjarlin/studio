import type { AssemblyConfiguration, ComponentInstance, ComponentProperty } from './types'

/** 只转换归属和协议唯一的旧属性；现场地址、凭据以及不支持的映射不进入模板。 */
export function productTemplate(source: AssemblyConfiguration) {
  const configuration: AssemblyConfiguration = JSON.parse(JSON.stringify(source))
  const components = configuration.components
  const rootPoints = source.properties.filter(
    (point) =>
      !components.some((component) =>
        point.key.startsWith(`${component.key}.${component.instanceKey}.`)
      )
  )
  let root: ComponentInstance | undefined
  if (source.modelId && rootPoints.length) {
    let index = 1
    while (
      components.some(
        (component) => component.key === 'base' && component.instanceKey === `instance${index}`
      )
    )
      index++
    root = {
      key: 'base',
      instanceKey: `instance${index}`,
      title: 'Base',
      modelId: source.modelId
    }
    components.push(root)
  }
  let mapped = 0
  for (const component of components) {
    component.connectionId = null
    const prefix = `${component.key}.${component.instanceKey}.`
    const points =
      component === root
        ? rootPoints
        : source.properties.filter((point) => point.key.startsWith(prefix))
    if (!points.length || component.protocol) continue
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
      continue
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
        key: component === root ? point.key : point.key.slice(prefix.length),
        readAddress: point.readAddress,
        writeAddress: point.writeAddress,
        scale: point.scale,
        offset: point.offset
      })
    }
    component.protocol = {
      driverId: first.driverId,
      protocolCode: first.protocolCode,
      properties
    }
    mapped += properties.length
  }
  if (root?.protocol && mapped === rootPoints.length && components.length === 1)
    configuration.modelId = undefined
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
