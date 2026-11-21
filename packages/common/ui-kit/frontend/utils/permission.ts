import { appConfig } from '@ui-kit/host/config'
import { getSessionState } from './auth'

import { createPermissionChecks } from '@zjarlin/system-permission/shared'

export const { checkPermi, checkRole } = createPermissionChecks(getSessionState, () => appConfig.dataMode === 'demo')
