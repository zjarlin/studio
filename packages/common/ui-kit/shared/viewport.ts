import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { Ref } from 'vue'

export const HOST_VIEWPORT: Token<HostViewportPort> = Symbol.for('host:viewport')

export interface HostViewportPort {
  mobile: Ref<boolean>
}
