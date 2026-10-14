import { onScopeDispose, watch } from 'vue'
import type { ScadaEventType } from '../../../../canvas-kernel/ui/src/events/event-map.d.mts'
import { validateEventBindings } from './events.mjs'
import type { DrawingReading } from './runtime.mjs'
import type { DrawingScene } from './scene.mjs'

type ReadingSnapshot = Pick<
  DrawingReading,
  'value' | 'status' | 'state' | 'quality' | 'alarm' | 'alarmLevel' | 'alarmLimit'
>

function equalValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true
  }
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  if (Array.isArray(left) !== Array.isArray(right)) {
    return false
  }
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  const keys = Object.keys(leftRecord)
  return (
    keys.length === Object.keys(rightRecord).length &&
    keys.every(
      (key) => Object.hasOwn(rightRecord, key) && equalValue(leftRecord[key], rightRecord[key])
    )
  )
}

function copyValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(copyValue)
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyValue(item)]))
  }
  return value
}

function snapshot(reading: DrawingReading): ReadingSnapshot {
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

/** 宿主提供已解析的真实读数；库负责运行态事件和计时器的生命周期。 */
export function useDrawingRuntimeEvents(options: {
  active: () => boolean
  context: () => string
  scene: () => DrawingScene | undefined
  readings: () => Record<string, DrawingReading>
  dispatch: (type: ScadaEventType, nodeId: string, value?: unknown) => void
}) {
  const timers: ReturnType<typeof setInterval>[] = []
  const previous = new Map<string, ReadingSnapshot>()

  function clear() {
    for (const timer of timers) {
      clearInterval(timer)
    }
    timers.length = 0
    previous.clear()
  }

  // 周期和绑定变化才重建计时器，轮询与时钟更新不改变周期起点。
  watch(
    () =>
      JSON.stringify({
        active: options.active(),
        context: options.context(),
        nodes: options.scene()?.nodes.map((node) => ({
          id: node.id,
          binding: node.binding,
          interval:
            node.eventBindings?.find((binding) => binding.event === 'TIMER')?.intervalMillis ??
            (node.eventBindings?.some((binding) => binding.event === 'TIMER') ? 1000 : undefined)
        }))
      }),
    () => {
      clear()
      if (!options.active()) {
        return
      }
      for (const node of options.scene()?.nodes ?? []) {
        const binding = validateEventBindings(node.eventBindings).find(
          (item) => item.event === 'TIMER'
        )
        if (!binding) {
          continue
        }
        const interval = binding.intervalMillis ?? 1000
        timers.push(
          setInterval(() => {
            if (!options.active()) {
              return
            }
            const reading = options.readings()[node.id]
            options.dispatch(
              'TIMER',
              node.id,
              reading?.status === 'good' ? reading.value : undefined
            )
          }, interval)
        )
      }
    },
    { immediate: true, flush: 'sync' }
  )

  watch(
    () => [options.active(), options.readings()] as const,
    ([active, readings]) => {
      if (!active) {
        return
      }
      const ids = new Set(Object.keys(readings))
      for (const id of previous.keys()) {
        if (!ids.has(id)) {
          previous.delete(id)
        }
      }
      for (const [id, reading] of Object.entries(readings)) {
        const next = snapshot(reading)
        const last = previous.get(id)
        previous.set(id, next)
        // 首次采样建立基线；时间戳刷新不会被解释为值变化。
        if (last && !equalValue(last, next)) {
          options.dispatch('CHANGE', id, next.value)
        }
      }
    },
    { immediate: true, flush: 'post' }
  )

  onScopeDispose(clear)
}
