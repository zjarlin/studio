import { validateEventBindings } from './events.mjs'

function equalValue(left, right) {
  if (Object.is(left, right)) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  if (Array.isArray(left) !== Array.isArray(right)) return false
  const leftKeys = Object.keys(left)
  return (
    leftKeys.length === Object.keys(right).length &&
    leftKeys.every((key) => Object.hasOwn(right, key) && equalValue(left[key], right[key]))
  )
}

function copyValue(value) {
  if (Array.isArray(value)) return value.map(copyValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyValue(item)]))
  }
  return value
}

function snapshot(reading) {
  return {
    value: reading.status === 'good' ? copyValue(reading.value) : undefined,
    status: reading.status,
    state: reading.state,
    quality: reading.quality,
    alarm: reading.alarm,
    alarmLevel: reading.alarmLevel,
    alarmLimit: reading.alarmLimit
  }
}

/** 运行事件状态机不依赖 Vue，宿主只负责把运行态、文档和实时读数同步进来。 */
export function createDrawingRuntimeEvents({
  dispatch,
  schedule = setInterval,
  cancel = clearInterval
}) {
  const timers = []
  const previous = new Map()
  let active = false
  let readings = {}
  let generation = 0

  function clear() {
    for (const timer of timers) cancel(timer)
    timers.length = 0
    previous.clear()
  }

  function configure(nextActive, scene, nextReadings = {}) {
    clear()
    readings = nextReadings
    const current = ++generation
    active = nextActive
    if (!active) return
    for (const node of [...(scene?.nodes ?? []), ...(scene?.shapes ?? [])]) {
      const binding = validateEventBindings(node.eventBindings).find(
        (item) => item.event === 'TIMER'
      )
      if (!binding) continue
      const interval = binding.intervalMillis ?? 1000
      timers.push(
        schedule(() => {
          if (!active || current !== generation) return
          const reading = readings[node.id]
          dispatch('TIMER', node.id, reading?.status === 'good' ? reading.value : undefined)
        }, interval)
      )
    }
  }

  function updateReadings(nextActive, nextReadings) {
    active = nextActive
    readings = nextReadings
    if (!active) return
    const ids = new Set(Object.keys(readings))
    for (const id of previous.keys()) {
      if (!ids.has(id)) previous.delete(id)
    }
    for (const [id, reading] of Object.entries(readings)) {
      const next = snapshot(reading)
      const last = previous.get(id)
      previous.set(id, next)
      // 首次采样建立基线；采样时间变化不属于值变化。
      if (last && !equalValue(last, next)) dispatch('CHANGE', id, next.value)
    }
  }

  function dispose() {
    generation++
    active = false
    readings = {}
    clear()
  }

  return { configure, updateReadings, dispose }
}
