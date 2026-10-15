import { validateEventBindings } from './events.mjs'
import { keyboardChord } from './keyboard.mjs'

const INTERACTION_EVENTS = new Set([
  'CLICK',
  'DOUBLE_CLICK',
  'POINTER_DOWN',
  'POINTER_UP',
  'POINTER_HOLD'
])

/** 指针和键盘共享按住生命周期；按住达到反应时间后只派发一次。 */
export function createDrawingInteractionEvents({
  dispatch,
  schedule = setTimeout,
  cancel = clearTimeout
}) {
  const holds = new Map()
  const activeKeys = new Map()
  let active = false
  let bindings = new Map()
  let generation = 0

  function clear() {
    for (const timer of holds.values()) cancel(timer)
    holds.clear()
    activeKeys.clear()
  }

  function configure(nextActive, scene) {
    clear()
    generation++
    active = nextActive
    bindings = new Map()
    if (!active) return
    for (const object of [...(scene?.nodes ?? []), ...(scene?.shapes ?? [])]) {
      bindings.set(object.id, validateEventBindings(object.eventBindings))
    }
  }

  function stopHold(source, nodeId) {
    const key = `${source}:${nodeId}`
    const timer = holds.get(key)
    if (timer !== undefined) cancel(timer)
    holds.delete(key)
  }

  function startHold(source, nodeId, value) {
    const binding = bindings.get(nodeId)?.find((item) => item.event === 'POINTER_HOLD')
    if (!binding) return
    const key = `${source}:${nodeId}`
    const current = generation
    stopHold(source, nodeId)
    holds.set(
      key,
      schedule(() => {
        if (!holds.has(key)) return
        holds.delete(key)
        if (active && current === generation) dispatch('POINTER_HOLD', nodeId, value)
      }, binding.reactionMillis ?? 500)
    )
  }

  function pointer(payload) {
    if (!active || !payload?.nodeId) return
    if (payload.type === 'POINTER_DOWN') {
      startHold('pointer', payload.nodeId, payload.value)
    } else if (payload.type === 'POINTER_UP' || payload.type === 'LEAVE') {
      stopHold('pointer', payload.nodeId)
    }
  }

  function keydown(event) {
    if (!active || event.repeat) return false
    let chord
    try {
      chord = keyboardChord(event)
    } catch {
      return false
    }
    const matches = []
    for (const [nodeId, nodeBindings] of bindings) {
      for (const binding of nodeBindings) {
        if (binding.equivalentKey !== chord || !INTERACTION_EVENTS.has(binding.event)) continue
        matches.push({ nodeId, event: binding.event })
        if (binding.event === 'POINTER_HOLD') startHold(`key:${chord}`, nodeId)
        else if (binding.event !== 'POINTER_UP') dispatch(binding.event, nodeId)
      }
    }
    if (!matches.length) return false
    activeKeys.set(chord, matches)
    return true
  }

  function keyup(event) {
    if (!active) return false
    let chord
    try {
      chord = keyboardChord(event)
    } catch {
      return false
    }
    const activeEntry = [...activeKeys.entries()].find(
      ([activeChord]) => activeChord === event.code || activeChord.endsWith(`+${event.code}`)
    )
    if (!activeEntry) return false
    const [activeChord, matches] = activeEntry
    activeKeys.delete(activeChord)
    for (const match of matches) {
      stopHold(`key:${activeChord}`, match.nodeId)
      if (match.event === 'POINTER_UP') dispatch('POINTER_UP', match.nodeId)
    }
    return true
  }

  function releaseAll() {
    clear()
  }

  function dispose() {
    active = false
    bindings = new Map()
    generation++
    clear()
  }

  return { configure, pointer, keydown, keyup, releaseAll, dispose }
}
