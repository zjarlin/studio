import type { VueTypeValidableDef, VueTypesInterface } from 'vue-types'
import { createTypes, toValidableType } from 'vue-types'
import type { CSSProperties } from 'vue'

type PropTypes = VueTypesInterface & {
  readonly style: VueTypeValidableDef<CSSProperties>
}
const newPropTypes = createTypes({
  func: undefined,
  bool: undefined,
  string: undefined,
  number: undefined,
  object: undefined,
  integer: undefined
}) as PropTypes

class propTypes extends newPropTypes {
  static override get style() {
    return toValidableType('style', {
      type: [String, Object]
    })
  }
}

export { propTypes }
