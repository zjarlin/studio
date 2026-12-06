/**
 * `GET /iot/home/statusCount`：本租户设备的五态计数。
 *
 * Kotlin 的对应物是 `IotStatsServiceImpl.getDeviceStatusCount()`，它先
 * `groupBy(deviceStatus)` + `select(deviceStatus, count(table))` 拿一张分组表，
 * 再在内存里把五个已知状态与「剩下的一堆」分开。
 *
 * ## 为什么这里是五次 count 而不是一次 group by
 *
 * JVM 是一次 `group by`，结果在内存里归并。TS 侧照抄会更容易「逐字节相同」，但
 * `db.queries()` 的 `computed` 只在**列**上做表达式，不提供分组键投影；
 * 而 `db.pages()` 不支持 `group by`。要在 TS 上真做一次分组，只能落一条裸 SQL ——
 * 那是硬约束禁止的（零裸 SQL）。
 *
 * 所以用**五次** `pages()`：一次不带状态条件（`total`）、四次按枚举名等值。
 * `state0` 由减法得出（`total - 四态之和`，负数夹 0），与 Kotlin 的
 * `(totalCount - knownCount).coerceAtLeast(0)` 逐字同义 —— 注意这个减法发生在
 * **同一批快照**上才对；分成五次语句时，中间有新设备插入就会让 `state0` 短暂偏离。
 * 这是已知偏离，记在台账（代价是「多一次往返」换「不写裸 SQL」，而这条端点被首页
 * 每 30s 轮询一次，不是统计对账口径）。
 *
 * ## 四态是**精确大小写**匹配（实测）
 *
 * 真库里有 `ONLINE`(3) / `on`(1) / `online`(3) / `NULL`(98)，JVM 回
 * `state1 = 3` —— 也就是只有 `ONLINE` 算在线，`on` / `online` 全进 `state0`。
 * `toUpperCase()` 之类的「顺手归一」会让 `state1` 从 3 变 7。
 */
import { visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  operationActorIdOf,
  type ContractOperationDb,
  type ContractOperationHandler,
} from '@zjarlin/system-api/backend'
import type { TableFilter } from '@zjarlin/grm-db/backend'
import '../model/device-status-model.ts'
import type { DeviceStatusCountView } from '../model/device-status-model.ts'

/** 本包读的模型名（`model/device-status-model.ts` 登记的那个）。 */
const DEVICE = 'IotDeviceStatusRecord'

/** Kotlin `IotDevice` 状态常量（`IotDeviceStatus` 枚举的名字）。 */
const ONLINE = 'ONLINE'
const OFFLINE = 'OFFLINE'
const HEARTBEAT_LOST = 'HEARTBEAT_LOST'
const DATA_ABNORMAL = 'DATA_ABNORMAL'

export const deviceStatusCount: ContractOperationHandler = async (
  db: ContractOperationDb,
  context: HttpContext,
  _body: Readonly<Record<string, unknown>>,
) => {
  // 这条端点在契约里是 `authenticated: true`：匿名要 401，不能靠「租户为 null
  // → 查全表」兜住（那会在匿名时回一份全租户的数字）。
  operationActorIdOf(context)
  const tenantId = visitTenantIdOf(context)
  const total = await countOf(db, tenantId, null)
  const online = await countOf(db, tenantId, ONLINE)
  const offline = await countOf(db, tenantId, OFFLINE)
  const heartbeatLost = await countOf(db, tenantId, HEARTBEAT_LOST)
  const dataAbnormal = await countOf(db, tenantId, DATA_ABNORMAL)
  const known = online + offline + heartbeatLost + dataAbnormal
  // `.coerceAtLeast(0)`：五次语句之间有新行插入时 known 可能超过 total。
  const unknown = Math.max(total - known, 0)
  const view: DeviceStatusCountView = {
    total: String(total),
    state0: String(unknown),
    state1: String(online),
    state2: String(offline),
    state3: String(heartbeatLost),
    state4: String(dataAbnormal),
  }
  return view
}

/**
 * 一次计数，返回**数字**（`state0` 要做减法，字符串没法减）。
 *
 * `page.total` 是十进制字符串（`cast(count(*) as text)` 的产物）。这里转 `Number()`
 * 是安全的：设备数不可能越过 2^53，而响应侧本来也要 `String(…)` 回来 ——
 * 与故障告警那份统计（直接透传字符串、不做算术）的差别只有这一条。
 */
async function countOf(
  db: Pick<ContractOperationDb, 'pages'>,
  // 租户号是 bigint：上下文给的是十进制文本，比较前不得经过 `Number()`。
  tenantId: string | null,
  status: string | null,
): Promise<number> {
  const filters: TableFilter[] = [{ kind: 'notEquals', property: 'deleted', value: 1 }]
  if (tenantId !== null) {
    filters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
  }
  if (status !== null) {
    filters.push({ kind: 'equals', property: 'deviceStatus', value: status })
  }
  const page = await db.pages(DEVICE).page({ properties: ['id'], filters, limit: 1 })
  return Number(page.total)
}
