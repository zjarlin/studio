/**
 * 把位号的工程属性贴到运行期读数上：运行期读数只带值/质量/报警，量程与单位在资产内容里。
 * 只补空缺（读数已有的字段不覆盖），因此宿主先贴过就以宿主为准，纯函数可重复调用。
 */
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

// 运行状态只来自宿主的真实采样；设计态颜色、缺失值和过期数据不能伪装成运行中。
export function drawingReadings(scene, observations, now = Date.now(), variables = []) {
  return Object.fromEntries(
    [...scene.nodes, ...(scene.shapes ?? [])].map((node) => {
      const binding = node.binding
      if (!binding) {
        return [node.id, { state: 'offline', status: 'unbound' }]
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
        return [node.id, { state: 'offline', status: 'stale', sampledAt: observation.sample.sourceTimeMillis }]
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
      const text =
        typeof value === 'number' && Number.isFinite(value)
          ? value.toFixed(binding.decimals)
          : typeof value === 'object'
            ? JSON.stringify(value)
            : String(value)
      // 位号报警优先于画面上的字符串比对：位号定义里配了报警限就以位号状态为准。
      // 画面自身的 alarmValue 只在不绑定项目变量（直接绑设备点位）时生效。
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
          text: text + (binding.unit ? ' ' + binding.unit : ''),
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
