// 工业图元的「插件视图」：几何来自数据库（iot_scada_asset, kind='SYMBOL'），
// 本模块只负责把它包成插件，并补上纯代码贡献（属性 / 事件）。几何一律由调用方传入。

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

const PLUGIN_ID = 'industrial-symbols'

/**
 * 同一份图元内容复用同一个插件实例。
 *
 * 注册表按 id 判等（同 id 不同对象直接抛「插件标识已注册」），而 catalog 是
 * computed 出来的新数组——不按内容签名记忆化的话，每次刷新都会被判成另一个插件。
 */
const cache = new Map()

/** 内容签名：插件视图只依赖这些字段，按固定键序序列化即可。 */
function signatureOf(symbols) {
  return JSON.stringify(
    symbols.map((symbol) => [
      symbol.code,
      symbol.name ?? '',
      symbol.category,
      symbol.width,
      symbol.height,
      symbol.parts,
      symbol.ports
    ])
  )
}

/**
 * 由调用方传入的图元定义生成工业图元插件。
 *
 * @param symbols 图元定义（来自 DB 资产 / 测试夹具）。空数组返回 `undefined`——
 *   注册表要求插件至少有一个图元，调用方用 `filter(Boolean)` 处理。
 */
export function industrialSymbolsPlugin(symbols) {
  if (!Array.isArray(symbols) || symbols.length === 0) return undefined
  const signature = signatureOf(symbols)
  const cached = cache.get(signature)
  if (cached) return cached
  const plugin = {
    id: PLUGIN_ID,
    symbols: symbols.map((symbol) => ({
      id: symbol.code,
      name: symbol.name ?? symbol.code,
      category: symbol.category,
      width: symbol.width,
      height: symbol.height,
      parts: symbol.parts,
      ports: symbol.ports,
      properties: propertyContributions[symbol.code] ?? [],
      events: eventContributions[symbol.code] ?? []
    }))
  }
  // 只留最近几份，避免频繁改动 catalog 时把整库几何长期攥在内存里。
  if (cache.size >= 4) cache.delete(cache.keys().next().value)
  cache.set(signature, plugin)
  return plugin
}
