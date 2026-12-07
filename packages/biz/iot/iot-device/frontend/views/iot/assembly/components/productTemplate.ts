import type {
  AssemblyConfiguration,
  ComponentProtocol,
  PropertyConfiguration
} from '../shared/types'

/**
 * 把旧产品的现场连接收敛成**协议种类**：
 * - 本体连接归本体协议；
 * - 组件点位所在的连接归对应组件协议。
 *
 * 寄存器地址、倍率、偏移属于设备侧的 plc4x 上下文绑定，**不进入任何组件的协议定义**：
 * 组件只定义物模型，现场地址在设备「接入」页按实例填写。转换因此只保留
 * 「这个对象用什么协议」，点位映射全部需要重新配置。
 * 不会为了「有协议可配」虚构一个 base 组件 —— 单体资产的本体就是它自己。
 */
export function productTemplate(source: AssemblyConfiguration) {
  const configuration: AssemblyConfiguration = JSON.parse(JSON.stringify(source))
  const components = configuration.components
  const protocolCodes = new Set<string>()

  /** 同一批点位必须来自同一条连接，且驱动与协议一致，才能确定一个协议种类。 */
  function protocolOf(points: PropertyConfiguration[]): ComponentProtocol | undefined {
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
    protocolCodes.add(first.protocolCode)
    return { driverId: first.driverId, protocolCode: first.protocolCode, properties: [] }
  }

  for (const component of components) {
    component.connectionId = null
    // 已有协议时也要归一：存量组件的 `protocol.properties` 可能还带着旧模板地址。
    // 转换的语义是「只留协议种类」，跳过去会让确认框说「地址已清空」而草稿里其实还在。
    if (component.protocol) {
      protocolCodes.add(component.protocol.protocolCode)
      component.protocol = protocolKindOf(component.protocol)
      continue
    }
    const prefix = `${component.key}.${component.instanceKey}.`
    const profile = protocolOf(source.properties.filter((point) => point.key.startsWith(prefix)))
    if (!profile) continue
    component.protocol = profile
  }

  const prefixes = components.map((component) => `${component.key}.${component.instanceKey}.`)
  const rootPoints = source.properties.filter((point) =>
    prefixes.every((prefix) => !point.key.startsWith(prefix))
  )
  if (configuration.protocol) {
    // 根协议已有值同样归一；否则「转换旧产品」会把根上的模板地址原样留在草稿里。
    protocolCodes.add(configuration.protocol.protocolCode)
    configuration.protocol = protocolKindOf(configuration.protocol)
  } else if (source.modelId && rootPoints.length) {
    const profile = protocolOf(rootPoints)
    if (profile) {
      configuration.protocol = profile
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
    // 协议种类能被保留，点位/动作/事件都必须在设备接入页重新配置。
    mapped: new Set([...protocolCodes].filter((code) => code.length > 0)).size,
    reset: source.properties.length + source.actions.length + source.events.length
  }
}

/**
 * 协议只留种类。写侧（后端组件保存、装配保存）都已有同一判据；转换这里提前归一，
 * 是为了让确认框的「保留 N 种协议」与用户随后看到的草稿形态一致。
 */
function protocolKindOf(protocol: ComponentProtocol): ComponentProtocol {
  return {
    driverId: protocol.driverId,
    protocolCode: protocol.protocolCode,
    properties: []
  }
}
