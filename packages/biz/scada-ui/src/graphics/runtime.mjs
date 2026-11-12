/**
 * 把位号的工程属性贴到运行期读数上：运行期读数只带值/质量/告警，量程与单位在资产内容里。
 * 只补空缺（读数已有的字段不覆盖），因此宿主先贴过就以宿主为准，纯函数可重复调用。
 */
import { fitShapeText } from './text-fit.mjs'

export function mergeEngineering(readings, assets) {
  const engineering = new Map(
    (assets ?? [])
      .filter((asset) => asset?.kind === 'VARIABLE')
      .map((asset) => [asset.id, asset.content?.engineering ?? {}])
  )
  return (readings ?? []).map((reading) => {
    const block = engineering.get(reading.id)
    if (!block || Object.keys(block).length === 0) {
      return reading
    }
    return {
      ...reading,
      ...(reading.rangeMin === undefined && typeof block.rangeMin === 'number'
        ? { rangeMin: block.rangeMin }
        : {}),
      ...(reading.rangeMax === undefined && typeof block.rangeMax === 'number'
        ? { rangeMax: block.rangeMax }
        : {})
    }
  })
}

/**
 * 位号量程 → 图元填充比例（0..1）：液位罐、仪表盘这类图元需要按工程量填色，
 * 而画面只存读数。量程缺一边或上下限相等时返回 null，图元退回纯状态着色，不假装有刻度。
 */
export function fillFraction(value, rangeMin, rangeMax) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (typeof rangeMin !== 'number' || typeof rangeMax !== 'number') return null
  if (!Number.isFinite(rangeMin) || !Number.isFinite(rangeMax) || rangeMax <= rangeMin) return null
  const ratio = (value - rangeMin) / (rangeMax - rangeMin)
  return Math.min(1, Math.max(0, ratio))
}

/** 量程来源：位号工程属性优先，画面绑定上的量程作为逐节点覆盖。 */
function effectiveRange(variable, binding) {
  const fromVariable = variable?.engineering ?? {}
  // 量程来源优先级：位号工程属性 > 运行期读数（宿主已合并的工程属性）> 画面逐节点覆盖。
  const min =
    typeof fromVariable.rangeMin === 'number'
      ? fromVariable.rangeMin
      : typeof variable?.rangeMin === 'number'
        ? variable.rangeMin
        : binding?.rangeMin
  const max =
    typeof fromVariable.rangeMax === 'number'
      ? fromVariable.rangeMax
      : typeof variable?.rangeMax === 'number'
        ? variable.rangeMax
        : binding?.rangeMax
  return { min, max }
}

const animationTargets = ['scale', 'rotation', 'x', 'y']

/** 把有效工程值线性映射到几何变化量；输入越界钳位，不支持脚本或插值代码。 */
export function evaluateShapeAnimations(value, animations = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined
  }
  const result = {}
  for (const target of animationTargets) {
    const mapping = animations[target]
    if (!mapping) {
      continue
    }
    const fraction = Math.max(
      0,
      Math.min(1, (value - mapping.inputMin) / (mapping.inputMax - mapping.inputMin))
    )
    const output = mapping.outputMin + fraction * (mapping.outputMax - mapping.outputMin)
    if (target === 'scale' && mapping.axis && mapping.axis !== 'both') {
      result.scaleX = mapping.axis === 'x' ? output : 1
      result.scaleY = mapping.axis === 'y' ? output : 1
    } else {
      result[target] = output
    }
  }
  return Object.keys(result).length ? result : undefined
}

function scalarText(value) {
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return ''
    }
  }
  return String(value)
}

/**
 * 以有限格式白名单渲染绑定值；类型不匹配时退回原始标量并标记 mismatch，
 * 既不伪造离散状态，也不把字符串硬当数字解析，宿主据此提示工程配置错误。
 */
export function formatShapeOutput(value, output = {}, legacyDecimals = 2) {
  const mode = output.mode ?? 'auto'
  const alignment = output.alignment ?? 'center'
  const decimals = output.decimals ?? legacyDecimals
  const integerDigits = output.integerDigits ?? 1
  const numberFormat = output.numberFormat ?? 'decimal'
  let text
  let mismatch = false
  if (mode === 'discrete' && (typeof value === 'boolean' || value === 0 || value === 1)) {
    text = value === true || value === 1 ? (output.trueText ?? '1') : (output.falseText ?? '0')
  } else if (
    (mode === 'numeric' || mode === 'auto') &&
    typeof value === 'number' &&
    Number.isFinite(value)
  ) {
    if (numberFormat === 'scientific') {
      text = value.toExponential(decimals)
    } else if (numberFormat !== 'decimal' && Number.isInteger(value)) {
      const radix = { hex: 16, octal: 8, binary: 2 }[numberFormat]
      text = Math.abs(value).toString(radix).toUpperCase()
      if (value < 0) text = '-' + text
    } else {
      const fixed = value.toFixed(decimals)
      const [integer, fraction] = fixed.split('.')
      const sign = integer.startsWith('-') ? '-' : ''
      text = sign + integer.slice(sign.length).padStart(integerDigits, '0')
      if (fraction !== undefined) text += '.' + fraction
    }
  } else {
    // 离散值只接受布尔与 0/1；另两种显式类型要求数值或标量，其余都算类型不匹配。
    mismatch = mode === 'numeric' ? typeof value !== 'number' : mode === 'discrete'
    text = scalarText(value)
  }
  return {
    text,
    alignment,
    appendUnit: !mismatch && (mode === 'auto' || mode === 'numeric'),
    mismatch
  }
}

const appearanceMatches = {
  lt: (value, rule) => value < rule.value,
  lte: (value, rule) => value <= rule.value,
  eq: (value, rule) => value === rule.value,
  gte: (value, rule) => value >= rule.value,
  gt: (value, rule) => value > rule.value,
  between: (value, rule) => value >= rule.value && value <= rule.value2
}

/** 有序阈值规则只消费已通过质量和新鲜度检查的数值，首条匹配规则生效。 */
export function evaluateAppearance(value, rules = []) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined
  }
  const rule = rules.find((item) => appearanceMatches[item.operator]?.(value, item))
  if (!rule) {
    return undefined
  }
  return {
    ...(rule.fill !== undefined ? { fill: rule.fill } : {}),
    ...(rule.stroke !== undefined ? { stroke: rule.stroke } : {}),
    ...(rule.hidden !== undefined ? { hidden: rule.hidden } : {})
  }
}

/**
 * 运行态位号条只列真正绑了位号的图元：布局容器、静态装饰这类没有 binding 的节点
 * 即使拿到 unbound 读数也不该出现在位号条里，否则业务页面底部会冒出一行
 * 「<布局名> · 未绑定」的噪声。
 */
export function boundRuntimePoints(scene, readings) {
  return [...scene.nodes, ...(scene.shapes ?? [])].filter(
    (node) => Boolean(node.binding) && Boolean(readings?.[node.id])
  )
}

// 运行状态只来自宿主的真实采样；设计态颜色、缺失值和过期数据不能伪装成运行中。
export function drawingReadings(
  scene,
  observations,
  now = Date.now(),
  variables = [],
  apiValues = {}
) {
  return Object.fromEntries(
    [...scene.nodes, ...(scene.shapes ?? [])].map((node) => {
      const binding = node.binding
      if (!binding) {
        return [node.id, { state: 'offline', status: 'unbound' }]
      }
      // 接口取值：宿主按 API 资产轮询后把结果按节点 ID 传进来，
      // 质量与新鲜度判据和点位读数保持同一套，不另写一份「接口值怎么算过期」。
      if (binding.api || binding.source) {
        const entry = apiValues[node.id]
        if (!entry) {
          return [node.id, { state: 'offline', status: 'missing' }]
        }
        if (entry.error) {
          return [node.id, { state: 'offline', status: 'bad', quality: String(entry.error) }]
        }
        const sampledAt = Number(entry.sampledAt)
        if (!Number.isFinite(sampledAt) || now - sampledAt > (binding.api?.maxAgeMillis ?? binding.maxAgeMillis)) {
          return [node.id, { state: 'offline', status: 'stale', sampledAt }]
        }
        if (entry.value == null) {
          return [node.id, { state: 'offline', status: 'missing' }]
        }
        const value = entry.value
        // 取值脚本产出的派生变量：与读数一起交给图元，模板/HTML 可直接引用。
        const variables = entry.variables && typeof entry.variables === 'object' ? entry.variables : undefined
        const output = formatShapeOutput(value, node.output, binding.decimals)
        const display =
          (output?.text ?? scalarText(value)) +
          (output?.appendUnit !== false && binding.unit ? ' ' + binding.unit : '')
        const fit =
          node.kind === 'text'
            ? fitShapeText(display, {
                ...(node.output ?? {}),
                width: node.width,
                height: node.height,
                fontSize: node.fontSize
              })
            : undefined
        const state =
          binding.alarmValue && String(value) === binding.alarmValue
            ? 'alarm'
            : binding.runningValue && String(value) === binding.runningValue
              ? 'running'
              : 'idle'
        const appearance = evaluateAppearance(value, node.appearanceRules)
        const animation = evaluateShapeAnimations(value, node.animations)
        return [
          node.id,
          {
            state,
            status: 'good',
            value,
            text: fit?.text ?? display,
            ...(node.kind === 'text'
              ? {
                  textAlignment: output.alignment,
                  ...(fit ? { textFontSize: fit.fontSize, textTruncated: fit.truncated } : {})
                }
              : {}),
            ...(output?.mismatch ? { outputMismatch: node.output?.mode ?? 'auto' } : {}),
            sampledAt,
            ...(variables ? { variables } : {}),
            ...(appearance ? { appearance } : {}),
            ...(animation ? { animation } : {})
          }
        ]
      }
      const variable = binding.variableId
        ? variables.find((item) => item.id === binding.variableId)
        : undefined
      const observation = binding.variableId
        ? variable && {
            sample: {
              value: variable.value,
              quality: variable.quality,
              sourceTimeMillis: variable.sampledAt
            }
          }
        : observations[binding.deviceId]?.find((item) => item.sample.key === binding.key)
      if (!observation) {
        return [node.id, { state: 'offline', status: 'missing' }]
      }
      const quality = String(observation.sample.quality).toLowerCase()
      if (quality === 'stale') {
        return [
          node.id,
          { state: 'offline', status: 'stale', sampledAt: observation.sample.sourceTimeMillis }
        ]
      }
      if (!['good', 'ok', 'normal'].includes(quality)) {
        return [node.id, { state: 'offline', status: 'bad', quality }]
      }
      if (observation.sample.value == null) {
        return [node.id, { state: 'offline', status: 'missing' }]
      }
      const sampledAt = observation.sample.sourceTimeMillis ?? Date.parse(observation.sampledAt)
      if (
        !Number.isFinite(sampledAt) ||
        sampledAt > now + 1000 ||
        now - sampledAt > binding.maxAgeMillis
      ) {
        return [node.id, { state: 'offline', status: 'stale', sampledAt }]
      }
      const value = observation.sample.value
      const output = formatShapeOutput(value, node.output, binding.decimals)
      // 单位属于显示内容：先拼单位再排版，截断时不会只切数值却留下孤立单位。
      const display =
        (output?.text ?? scalarText(value)) +
        (output?.appendUnit !== false && binding.unit ? ' ' + binding.unit : '')
      // 文本形状按图元框排版：溢出策略与运行期字号适配只作用于渲染结果，不回写设计文档。
      const fit =
        node.kind === 'text'
          ? fitShapeText(display, {
              ...(node.output ?? {}),
              width: node.width,
              height: node.height,
              fontSize: node.fontSize
            })
          : undefined
      // 位号告警优先于画面上的字符串比对：位号定义里配了告警限就以位号状态为准。
      // 画面自身的 alarmValue 只在不绑定租户变量（直接绑设备点位）时生效。
      const variableAlarm = typeof variable?.alarm === 'string' ? variable.alarm : 'NORMAL'
      const state =
        variableAlarm !== 'NORMAL'
          ? 'alarm'
          : binding.alarmValue && String(value) === binding.alarmValue
            ? 'alarm'
            : binding.runningValue && String(value) === binding.runningValue
              ? 'running'
              : 'idle'
      // 只有质量正常且是数值读数时才给填充比例：坏质量/过期不能伪装成有刻度。
      const range = effectiveRange(variable, binding)
      const fraction = fillFraction(
        typeof value === 'number' ? value : Number.NaN,
        range.min,
        range.max
      )
      const appearance = evaluateAppearance(value, node.appearanceRules)
      const animation = evaluateShapeAnimations(value, node.animations)
      return [
        node.id,
        {
          state,
          status: 'good',
          value,
          text: fit?.text ?? display,
          ...(node.kind === 'text'
            ? {
                textAlignment: output.alignment,
                ...(fit ? { textFontSize: fit.fontSize, textTruncated: fit.truncated } : {})
              }
            : {}),
          // 值类型与位号实际类型不符时不静默降级：宿主据此提示工程配置问题。
          ...(output?.mismatch ? { outputMismatch: node.output?.mode ?? 'auto' } : {}),
          sampledAt,
          ...(appearance ? { appearance } : {}),
          ...(animation ? { animation } : {}),
          ...(fraction === null
            ? {}
            : { fillFraction: fraction, rangeMin: range.min, rangeMax: range.max }),
          ...(variableAlarm !== 'NORMAL'
            ? {
                alarm: variableAlarm,
                alarmLevel: variable.alarmLevel ?? null,
                alarmLimit: variable.alarmLimit ?? null
              }
            : {})
        }
      ]
    })
  )
}
