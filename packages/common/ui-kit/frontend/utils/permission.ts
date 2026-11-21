import { appConfig } from '@ui-kit/host/config'
import { getSessionState } from '@zjarlin/system-auth/session'
import { createPermissionChecks } from '@zjarlin/system-permission/shared'

export const { checkPermi, checkRole } = createPermissionChecks(getSessionState, () => appConfig.dataMode === 'demo')
