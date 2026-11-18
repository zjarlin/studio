export const SHAPE_INPUT_MODES = ['value', 'slider']
export const SHAPE_INPUT_TYPES = ['number', 'boolean', 'string']
export const SHAPE_INPUT_DIRECTIONS = ['horizontal', 'vertical']

const finite = (value) => typeof value === 'number' && Number.isFinite(value)

/**
 * 图形交互输入只描述操作界面和安全边界，真实目标始终由已保存的 binding 决定。
 * 这样运行端不能通过改请求把值写到画面之外的位号或设备点。
 */
export function validateShapeInput(value) {
  if (value == null) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalidShapeInput')
  const allowed = [
    'mode', 'valueType', 'direction', 'minimum', 'maximum', 'step',
    'safeMinimum', 'safeMaximum', 'travel', 'priority', 'confirm'
  ]
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw new Error('invalidShapeInput')
  const mode = value.mode ?? 'value'
  const valueType = value.valueType ?? 'number'
  const direction = value.direction ?? 'horizontal'
  const priority = value.priority ?? 0
  const confirm = value.confirm ?? true
  if (!SHAPE_INPUT_MODES.includes(mode) || !SHAPE_INPUT_TYPES.includes(valueType)) {
    throw new Error('invalidShapeInput')
  }
  if (!SHAPE_INPUT_DIRECTIONS.includes(direction) || !Number.isInteger(priority) || priority < 0 || priority > 255) {
    throw new Error('invalidShapeInput')
  }
  if (typeof confirm !== 'boolean') throw new Error('invalidShapeInput')
  if (mode === 'slider' && valueType !== 'number') throw new Error('invalidShapeInput')
  const numeric = ['minimum', 'maximum', 'safeMinimum', 'safeMaximum']
  for (const key of numeric) {
    if (value[key] !== undefined && (!finite(value[key]) || Math.abs(value[key]) > 1e15)) {
      throw new Error('invalidShapeInput')
    }
  }
  const minimum = value.minimum ?? 0
  const maximum = value.maximum ?? 100
  const safeMinimum = value.safeMinimum ?? minimum
  const safeMaximum = value.safeMaximum ?? maximum
  const step = value.step ?? 1
  const travel = value.travel ?? 240
  if (valueType === 'number') {
    if (!finite(minimum) || !finite(maximum) || maximum <= minimum || !finite(step) || step <= 0 || step > maximum - minimum) {
      throw new Error('invalidShapeInput')
    }
    if (!finite(safeMinimum) || !finite(safeMaximum) || safeMinimum < minimum || safeMaximum > maximum || safeMaximum < safeMinimum) {
      throw new Error('invalidShapeInput')
    }
  } else if (numeric.some((key) => value[key] !== undefined) || value.step !== undefined) {
    throw new Error('invalidShapeInput')
  }
  if (!Number.isInteger(travel) || travel < 80 || travel > 1000) throw new Error('invalidShapeInput')
  return {
    mode,
    valueType,
    direction,
    ...(valueType === 'number' ? { minimum, maximum, step, safeMinimum, safeMaximum } : {}),
    travel,
    priority,
    confirm
  }
}

/** 将操作员输入归一化并执行安全区校验；校验失败不产生动作。 */
export function normalizeShapeInputValue(value, input) {
  const config = validateShapeInput(input)
  if (!config) throw new Error('invalidShapeInput')
  if (config.valueType === 'number') {
    const number = typeof value === 'number' ? value : Number(String(value).trim())
    if (!finite(number) || number < config.safeMinimum || number > config.safeMaximum) {
      throw new Error('shapeInputOutsideSafeRange')
    }
    const stepCount = (number - config.minimum) / config.step
    if (!finite(stepCount)) throw new Error('invalidShapeInputValue')
    const steps = Math.floor(stepCount + 0.5)
    const normalized = config.minimum + steps * config.step
    if (!finite(normalized)) throw new Error('invalidShapeInputValue')
    return Math.min(config.maximum, Math.max(config.minimum, Number(normalized.toPrecision(15))))
  }
  if (config.valueType === 'boolean') {
    if (value === true || value === false) return value
    if (value === 1 || value === '1' || value === 'true') return true
    if (value === 0 || value === '0' || value === 'false') return false
    throw new Error('invalidShapeInputValue')
  }
  if (typeof value !== 'string' || value.length > 10000) throw new Error('invalidShapeInputValue')
  return value
}
