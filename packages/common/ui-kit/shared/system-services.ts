import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { SystemServices } from '../frontend/system-services/services.ts'

export const SYSTEM_SERVICES: Token<SystemServices> = Symbol('ui-kit.system-services')
