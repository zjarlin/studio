import type { Slots } from 'vue'
import type { Recordable } from '../types/schema.ts'
import { isFunction } from '../value/is.ts'

/** TSX 渲染函数里按名字取插槽的返回内容；插槽不存在或不是函数时返回 null。 */
export const getSlot = (slots: Slots, slot = 'default', data?: Recordable) => {
  if (!slots || !Reflect.has(slots, slot)) {
    return null
  }
  if (!isFunction(slots[slot])) {
    console.error(`${slot} is not a function!`)
    return null
  }
  const slotFn = slots[slot]
  if (!slotFn) return null
  return slotFn(data)
}
