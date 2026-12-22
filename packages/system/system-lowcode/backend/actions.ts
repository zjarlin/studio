import type { Principal } from '@zjarlin/plugin-sdk/backend'
import {
  normalizeActions,
  type LowCodeActionDefinition,
  type LowCodeActionExecution,
} from '../shared/actions.ts'

export class ActionError extends Error {}

/** 宿主注册的动作网关；低代码插件只传稳定绑定与已鉴权输入，不解释用户代码。 */
export interface HostActionGateway {
  execute(input: {
    binding: LowCodeActionDefinition['binding']
    payload: Record<string, unknown>
    actor: Pick<Principal, 'user' | 'tenant' | 'role' | 'actions'>
  }): Promise<LowCodeActionExecution | unknown>
}

export function actionOf(definition: Record<string, unknown>, actionId: string): LowCodeActionDefinition | undefined {
  return normalizeActions(definition.actions).find(item => item.id === actionId)
}

/** 页面动作权限与低代码资源写权限使用同一主体快照，管理员仍可执行。 */
export function canRunAction(principal: Principal, action: LowCodeActionDefinition) {
  if (principal.role === 'admin') return true
  return principal.actions?.includes(action.permission) === true
}

export async function executeAction(
  gateway: HostActionGateway,
  principal: Principal,
  action: LowCodeActionDefinition,
  body: unknown,
): Promise<LowCodeActionExecution> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ActionError('动作请求必须是对象')
  }
  const payload = body as Record<string, unknown>
  if (action.scope === 'row' && (!payload.row || typeof payload.row !== 'object' || Array.isArray(payload.row))) {
    throw new ActionError('行动作缺少当前记录')
  }
  const raw = await gateway.execute({
    binding: action.binding,
    payload,
    actor: {
      user: principal.user,
      tenant: principal.tenant,
      ...(principal.role ? { role: principal.role } : {}),
      ...(principal.actions ? { actions: principal.actions } : {}),
    },
  })
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: true, data: raw }
  }
  const result = raw as LowCodeActionExecution
  if (result.ok === false) {
    throw new ActionError(typeof result.message === 'string' ? result.message : '动作执行失败')
  }
  return result
}
