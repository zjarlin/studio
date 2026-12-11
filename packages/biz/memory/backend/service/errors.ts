/**
 * 错误语义。
 *
 * 旧插件用 `MemoryError::{Input, Access, Missing, Stale, Storage}` 映射成
 * 400 / 403 / 404 / 409 / 503，响应体固定 `{error}`。本仓的平台错误只认得
 * `validation / authentication / authorization / notFound / conflict` 五类
 * （`PLATFORM_ERROR_STATUS`），没有 503 —— 所以「存储暂不可用」这一支在这里
 * **保留为独立错误类型**，由 Controller 显式翻成 503 信封，而不是硬塞进
 * `conflict`（那会让「库挂了」看起来像「版本冲突」，重试语义完全不同）。
 *
 * 文案逐字照旧插件的 `IntoResponse`：已发布的前端与文档按这几句话做提示，
 * 换文案等于改协议。`{error}` 的直接形状由 Controller 负责。
 */
export type MemoryFailureKind = 'input' | 'access' | 'missing' | 'stale' | 'storage'

export class MemoryFailure extends Error {
  constructor(
    readonly kind: MemoryFailureKind,
    message: string,
  ) {
    super(message)
    this.name = 'MemoryFailure'
  }
}

export function inputError(message: string): MemoryFailure {
  return new MemoryFailure('input', message)
}

export function accessDenied(): MemoryFailure {
  return new MemoryFailure('access', '没有访问权限')
}

export function missingRecord(): MemoryFailure {
  return new MemoryFailure('missing', '记录不存在或已被删除')
}

export function staleRecord(): MemoryFailure {
  return new MemoryFailure('stale', '内容已被其他会话修改，请刷新后重试')
}

export function storageError(cause: unknown): MemoryFailure {
  const detail = cause instanceof Error ? cause.message : String(cause)
  return new MemoryFailure('storage', `存储暂不可用，请稍后重试（${detail}）`)
}

/**
 * 透明地包装一段库操作：`MemoryFailure` 原样透出，**数据库故障**翻译成 `storage`。
 *
 * ## 为什么不是「所有异常都算存储故障」（本轮修掉的缺陷）
 *
 * 早先这里写的是「任何非 `MemoryFailure` 的异常都归到 `storage`」，于是
 * `jsonBodyOf` 的类型断言漏下来的 `undefined.trim()`（请求体缺字段）被报成
 * 503「存储暂不可用」—— 客户端会把它当服务挂了去重试，而真正的问题是少填了一个字段。
 * 实测（dev 库）：
 *
 * ```bash
 * curl -X POST .../memory/spaces -d '{}'   # 修前 503 存储暂不可用；修后 400 空间名称须为 1 至 80 个字符
 * ```
 *
 * 现在的判据只有两类是 `storage`：
 *
 * | 来源 | 形状 |
 * | --- | --- |
 * | `tgm-ext` 事务边界翻译过的连接故障 | `DatabaseUnavailableError` / `DatabaseAuthError` |
 * | 逃过翻译的驱动错误（SQLSTATE / `ECONN*` 等） | 按 `code` / `message` 判，见下 |
 *
 * 其余异常（`TypeError`、`RangeError`、`SyntaxError`…）是**程序缺陷**：假装配错误
 * 会把它伪装成「服务暂时不可用」，线上只会表现为无穷重试。这类错误直接冒到宿主，
 * 由 500 + 日志定位。
 *
 * 判据不 import `tgm-ext` 的错误类：那是后端半边的依赖，而 `inStore` 是纯语义层；
 * 按 `name` / `code` 判形状（跨 realm 安全），类名漂移由 `tests/errors.test.ts` 守。
 */
const STORAGE_ERROR_NAMES = new Set(['DatabaseUnavailableError', 'DatabaseAuthError'])

/**
 * 逃过 `tgm-ext` 翻译的驱动级故障码。
 *
 * 前 9 项与 `tgm-ext/backend/errors.ts` 的 `DatabaseUnavailableError` 判据**逐字一致**
 * （那边改表时这里要跟着改；`tests/errors.test.ts` 钉住了代表性样本）。多出来的几项：
 * - `080xx`：SQLSTATE 连接类异常（`tgm-ext` 只列了 `08` 里的三个码）；
 * - `28P01` / `28000`：凭据错误 —— `tgm-ext` 翻成 `DatabaseAuthError`，同样属于
 *   「运维要看的存储故障」，不是调用方的参数错误；
 * - `SQLITE_*`：SQLite 单机版没有 PG 的 SQLSTATE，锁冲突 / IO 失败同样是存储故障。
 */
const DRIVER_FAILURE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  '57P01',
  '57P02',
  '57P03',
  '53300',
  '08000',
  '08003',
  '08006',
  '08001',
  '08004',
  '28P01',
  '28000',
  'SQLITE_BUSY',
  'SQLITE_LOCKED',
  'SQLITE_IOERR',
])

function driverCodeOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) return ''
  const candidate = error as {
    code?: unknown
    cause?: { code?: unknown }
    driverError?: { code?: unknown }
  }
  return String(candidate.driverError?.code ?? candidate.code ?? candidate.cause?.code ?? '')
}

function isStorageFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const name = (error as { name?: unknown }).name
  if (typeof name === 'string' && STORAGE_ERROR_NAMES.has(name)) return true
  const code = driverCodeOf(error)
  if (code !== '' && DRIVER_FAILURE_CODES.has(code)) return true
  if (code.startsWith('08')) return true
  const message = error instanceof Error ? error.message : ''
  return /Connection terminated|connection timeout|timeout exceeded when trying to connect/i.test(message)
}

export async function inStore<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof MemoryFailure) throw error
    if (isStorageFailure(error)) throw storageError(error)
    throw error
  }
}

/** 记录标识校验：32 位十六进制。与旧插件 `access::require_id` 同形。 */
export function requireId(value: string | undefined | null): string {
  if (typeof value !== 'string' || value.length !== 32 || !/^[0-9a-f]{32}$/i.test(value)) {
    throw inputError('节点或关系 ID 无效')
  }
  return value
}

/** 消息里的 ID 校验（异常文案不同，便于排障）。 */
export function requireAnyId(value: string | undefined | null, label = '记录'): string {
  if (typeof value !== 'string' || value.length !== 32 || !/^[0-9a-f]{32}$/i.test(value)) {
    throw inputError(`${label} ID 无效`)
  }
  return value
}

export function isMemoryFailure(value: unknown): value is MemoryFailure {
  return value instanceof MemoryFailure
}
