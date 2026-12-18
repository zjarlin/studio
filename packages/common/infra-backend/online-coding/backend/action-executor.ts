import type { OnlineCoding, RunOutcome } from './index.ts'

export type HostActionRequest = {
  binding: { kind: 'online-code' | 'host-action'; target: string }
  payload: Record<string, unknown>
  actor: {
    user: string
    tenant: string
    role?: string
    actions?: readonly string[]
  }
}

export type HostActionResult = {
  ok?: boolean
  message?: string
  refresh?: boolean
  data?: unknown
}

/** 宿主动作网关：结构上可直接注册为低代码插件的 `host:action` 服务。 */
export interface OnlineCodeActionGateway {
  execute(input: HostActionRequest): Promise<HostActionResult>
}

function responseResult(outcome: RunOutcome): HostActionResult {
  if (outcome.status >= 400) {
    throw new Error(outcome.body || `在线动作执行失败（HTTP ${outcome.status}）`)
  }
  let parsed: unknown = outcome.body
  try {
    parsed = outcome.body ? JSON.parse(outcome.body) : null
  } catch {
    // 非 JSON 响应按普通结果返回，不能把成功的纯文本响应当成解析失败。
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const result = parsed as HostActionResult
    if (result.ok === false) throw new Error(result.message ?? '在线动作执行失败')
    return result
  }
  return { ok: true, data: parsed }
}

/**
 * 把 online-coding 的当前发布版本适配成宿主动作网关。
 *
 * 身份只通过请求头传递，不写进环境变量；每个动作使用独立 val 与 SQLite。
 * Worker 不是强安全边界，只允许可信管理员编排代码，陌生代码由宿主切到进程/容器隔离。
 */
export function createOnlineCodeActionGateway(coding: Pick<OnlineCoding, 'run'>): OnlineCodeActionGateway {
  return {
    async execute(input) {
      if (input.binding.kind !== 'online-code') {
        throw new Error(`在线代码网关不支持绑定类型：${input.binding.kind}`)
      }
      const headers = new Headers({ 'content-type': 'application/json' })
      headers.set('x-action-tenant', input.actor.tenant)
      headers.set('x-action-user', input.actor.user)
      if (input.actor.role) headers.set('x-action-role', input.actor.role)
      const request = new Request(`https://online-code.invalid/actions/${encodeURIComponent(input.binding.target)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          target: input.binding.target,
          tenant: input.actor.tenant,
          user: input.actor.user,
          payload: input.payload,
        }),
      })
      const outcome = await coding.run(input.binding.target, request)
      return responseResult(outcome)
    },
  }
}
