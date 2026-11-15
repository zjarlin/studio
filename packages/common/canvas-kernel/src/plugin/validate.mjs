// 插件校验：返回中文错误列表（空数组表示合法）。纯函数，不执行任意脚本。

import { CANVAS_EVENT_TYPES } from '../events/event-map.mjs'

// `json` 是整段结构属性（表单 schema 这类拆不开的嵌套 JSON），与标量走不同的归一化分支。
const PROPERTY_KINDS = ['text', 'number', 'select', 'color', 'boolean', 'binding', 'list', 'id', 'json']
const PART_ID = /^[A-Za-z0-9_-]{1,80}$/

/** 校验单个图元：标识、零件、端口、属性、事件。 */
export function validateSymbolPlugin(symbol) {
  const errors = []
  if (!symbol?.id || typeof symbol.id !== 'string') {
    errors.push('图元缺少 id')
  }
  if (!symbol?.category || typeof symbol.category !== 'string') {
    errors.push(`图元 ${symbol?.id ?? ''} 缺少 category`)
  }
  if (!Number.isFinite(symbol?.width) || !Number.isFinite(symbol?.height) || symbol.width <= 0 || symbol.height <= 0) {
    errors.push(`图元 ${symbol?.id ?? ''} 的宽高必须是正数`)
  }
  if (symbol?.render !== undefined && typeof symbol.render !== 'function') {
    errors.push(`图元 ${symbol?.id ?? ''} 的 render 必须是函数`)
  }
  if (symbol?.component !== undefined && (!symbol.component || !['object', 'function'].includes(typeof symbol.component))) {
    errors.push(`图元 ${symbol?.id ?? ''} 的 component 必须是组件`)
  }
  if (symbol?.previewComponent !== undefined && typeof symbol.previewComponent !== 'boolean') {
    errors.push(`图元 ${symbol?.id ?? ''} 的 previewComponent 必须是布尔值`)
  }
  const parts = symbol?.parts
  if (!Array.isArray(parts) || parts.length === 0) {
    errors.push(`图元 ${symbol?.id ?? ''} 至少需要一个零件`)
  } else {
    const seen = new Set()
    for (const part of parts) {
      if (!part?.id || !PART_ID.test(part.id)) {
        errors.push(`图元 ${symbol.id} 的零件标识不合法：${part?.id ?? ''}`)
        continue
      }
      if (seen.has(part.id)) {
        errors.push(`图元 ${symbol.id} 的零件标识重复：${part.id}`)
      }
      seen.add(part.id)
      if (part.image === undefined && part.d === undefined && part.text === undefined) {
        errors.push(`图元 ${symbol.id} 的零件 ${part.id} 没有图片、路径或文本`)
      }
    }
  }
  const ports = symbol?.ports
  if (!Array.isArray(ports)) {
    errors.push(`图元 ${symbol?.id ?? ''} 缺少端口列表`)
  } else {
    const width = Number(symbol.width)
    const height = Number(symbol.height)
    const seen = new Set()
    for (const port of ports) {
      if (!port?.id) {
        errors.push(`图元 ${symbol?.id ?? ''} 的端口缺少标识`)
        continue
      }
      if (seen.has(port.id)) {
        errors.push(`图元 ${symbol.id} 的端口标识重复：${port.id}`)
      }
      seen.add(port.id)
      if (!Number.isFinite(port.x) || !Number.isFinite(port.y)) {
        errors.push(`图元 ${symbol.id} 的端口 ${port.id} 坐标必须是有限数`)
        continue
      }
      if (Number.isFinite(width) && Number.isFinite(height) && (port.x < 0 || port.x > width || port.y < 0 || port.y > height)) {
        errors.push(`图元 ${symbol.id} 的端口 ${port.id} 超出画布范围`)
      }
    }
  }
  const properties = symbol?.properties
  if (properties !== undefined) {
    if (!Array.isArray(properties)) {
      errors.push(`图元 ${symbol?.id ?? ''} 的 properties 必须是数组`)
    } else {
      const seen = new Set()
      for (const property of properties) {
        if (!property?.key) {
          errors.push(`图元 ${symbol?.id ?? ''} 的属性缺少 key`)
          continue
        }
        if (seen.has(property.key)) {
          errors.push(`图元 ${symbol.id} 的属性 key 重复：${property.key}`)
        }
        seen.add(property.key)
        if (!PROPERTY_KINDS.includes(property.kind)) {
          errors.push(`图元 ${symbol.id} 的属性 ${property.key} 类型不在允许范围：${property.kind}`)
        }
        if (property.apply !== undefined && typeof property.apply !== 'function') {
          errors.push(`图元 ${symbol.id} 的属性 ${property.key} 的 apply 必须是函数`)
        }
        if (property.kind === 'list') {
          // 列表属性必须给出项定义，否则属性面板无法渲染每一项。
          if (!Array.isArray(property.itemSchema) || property.itemSchema.length === 0) {
            errors.push(`图元 ${symbol.id} 的列表属性 ${property.key} 缺少 itemSchema`)
          } else {
            const itemKeys = new Set()
            for (const field of property.itemSchema) {
              if (!field?.key) {
                errors.push(`图元 ${symbol.id} 的列表属性 ${property.key} 的字段缺少 key`)
                continue
              }
              if (itemKeys.has(field.key)) {
                errors.push(`图元 ${symbol.id} 的列表属性 ${property.key} 的字段 key 重复：${field.key}`)
              }
              itemKeys.add(field.key)
              if (!PROPERTY_KINDS.includes(field.kind)) {
                errors.push(`图元 ${symbol.id} 的列表属性 ${property.key} 的字段 ${field.key} 类型不在允许范围：${field.kind}`)
              }
              if (field.kind === 'list' && (!Array.isArray(field.itemSchema) || field.itemSchema.length === 0)) {
                errors.push(`图元 ${symbol.id} 的列表属性 ${property.key} 的字段 ${field.key} 缺少 itemSchema`)
              }
            }
          }
        }
      }
    }
  }
  const events = symbol?.events
  if (events !== undefined) {
    if (!Array.isArray(events)) {
      errors.push(`图元 ${symbol?.id ?? ''} 的 events 必须是数组`)
    } else {
      const seen = new Set()
      for (const event of events) {
        if (!event?.id) {
          errors.push(`图元 ${symbol?.id ?? ''} 的事件缺少 id`)
          continue
        }
        if (seen.has(event.id)) {
          errors.push(`图元 ${symbol.id} 的事件 id 重复：${event.id}`)
        }
        seen.add(event.id)
        if (!CANVAS_EVENT_TYPES.includes(event.kind)) {
          errors.push(`图元 ${symbol.id} 的事件 ${event.id} 类型不在允许范围：${event.kind}`)
        }
        if (event.onEvent !== undefined && typeof event.onEvent !== 'function') {
          errors.push(`图元 ${symbol.id} 的事件 ${event.id} 的 onEvent 必须是函数`)
        }
      }
    }
  }
  return errors
}

/** 校验插件包：id 唯一、图元合法、code 不重复、生命周期为函数。 */
export function validateCanvasPlugin(plugin) {
  const errors = []
  if (!plugin?.id || typeof plugin.id !== 'string') {
    errors.push('插件缺少 id')
  }
  if (!Array.isArray(plugin?.symbols) || plugin.symbols.length === 0) {
    errors.push(`插件 ${plugin?.id ?? ''} 至少需要一个图元`)
  } else {
    const codes = new Set()
    for (const symbol of plugin.symbols) {
      for (const error of validateSymbolPlugin(symbol)) {
        errors.push(error)
      }
      if (symbol?.id) {
        if (codes.has(symbol.id)) {
          errors.push(`插件 ${plugin.id} 的图元标识重复：${symbol.id}`)
        }
        codes.add(symbol.id)
      }
    }
  }
  if (plugin?.setup !== undefined && typeof plugin.setup !== 'function') {
    errors.push(`插件 ${plugin?.id ?? ''} 的 setup 必须是函数`)
  }
  if (plugin?.dispose !== undefined && typeof plugin.dispose !== 'function') {
    errors.push(`插件 ${plugin?.id ?? ''} 的 dispose 必须是函数`)
  }
  if (plugin?.slots !== undefined) {
    if (!plugin.slots || typeof plugin.slots !== 'object' || Array.isArray(plugin.slots)) {
      errors.push(`插件 ${plugin?.id ?? ''} 的 slots 必须是对象`)
    } else {
      for (const [slot, components] of Object.entries(plugin.slots)) {
        if (!['leftPanel', 'rightPanel', 'inspector', 'toolbar'].includes(slot)) {
          errors.push(`插件 ${plugin?.id ?? ''} 的界面插槽不受支持：${slot}`)
        } else if (!Array.isArray(components)) {
          errors.push(`插件 ${plugin?.id ?? ''} 的界面插槽 ${slot} 必须是组件数组`)
        }
      }
    }
  }
  return errors
}
