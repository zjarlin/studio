/**
 * 只读平台错误的形状（`kind` + `status`）。
 *
 * 为什么不在用例里 `import { isPlatformError } from '@zjarlin/platform-http-contract/shared'`：
 * `aspectt` 必须能被**任何**宿主用，它的用例不该为了判一个形状而依赖
 * `platform-http`。这条夹具复刻的就是那个函数的两行判据（跨 realm 安全的属性读），
 * 平台侧的同一个判据在 `platform-http/tests/shared.test.ts` 里另有覆盖。
 */
export function platformLikeError(value: unknown): { kind: string; status: number } | undefined {
  const candidate = value as { kind?: unknown; status?: unknown } | null | undefined
  if (candidate === null || typeof candidate !== 'object') return undefined
  if (typeof candidate.kind !== 'string' || typeof candidate.status !== 'number') return undefined
  return { kind: candidate.kind, status: candidate.status }
}
