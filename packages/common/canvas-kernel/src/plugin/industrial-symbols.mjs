import { INDUSTRIAL_SYMBOLS } from '../catalog/catalog.mjs'

const propertyContributions = {
  'centrifugal-pump': [
    // 额定转速是铭牌参数：只当分母（转速比例条）与工程记录，
    // 实时转速只能来自位号绑定或 FBD 的 data:speed 端口，画布不拿它冒充采样值。
    {
      key: 'speed',
      label: '额定转速',
      kind: 'number',
      default: 1450,
      group: '运行参数',
      apply(value, node) {
        return { config: { ...node.config, speed: Number(value) } }
      }
    }
  ],
  'vertical-tank': [
    {
      key: 'capacity',
      label: '容量',
      kind: 'number',
      default: 100,
      group: '设备参数',
      apply(value, node) {
        return { config: { ...node.config, capacity: Number(value) } }
      }
    }
  ]
}

const eventContributions = {
  'centrifugal-pump': [
    {
      id: 'pump-click-message',
      kind: 'CLICK',
      label: '点击提示运行状态',
      onEvent(_payload, node) {
        return [{ type: 'SHOW_MESSAGE', message: `${node.id}：${node.state ?? 'idle'}` }]
      }
    }
  ],
  'vertical-tank': [
    {
      id: 'tank-double-click-message',
      kind: 'DOUBLE_CLICK',
      label: '双击提示当前液位',
      onEvent(_payload, node) {
        return [{ type: 'SHOW_MESSAGE', message: `${node.id}：${node.value ?? '--'}` }]
      }
    }
  ]
}

/** 工业图元插件：保持原 catalog 几何兼容，仅在插件视图中追加贡献契约。 */
export const INDUSTRIAL_SYMBOLS_PLUGIN = {
  id: 'industrial-symbols',
  symbols: INDUSTRIAL_SYMBOLS.map((symbol) => ({
    id: symbol.code,
    name: symbol.code,
    category: symbol.category,
    width: symbol.width,
    height: symbol.height,
    parts: symbol.parts,
    ports: symbol.ports,
    properties: propertyContributions[symbol.code] ?? [],
    events: eventContributions[symbol.code] ?? []
  }))
}
