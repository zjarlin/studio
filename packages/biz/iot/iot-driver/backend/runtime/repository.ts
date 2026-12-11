/**
 * `iot_driver_source` 的读写端口。
 *
 * ## 为什么 SQL 在这里，而不在 service / controller
 *
 * 「哪一列、哪种方言、乐观并发怎么判」是本表的领域知识。HTTP 面只回答
 * 「这次请求能不能写」，采集 worker 只回答「启动时要装哪些源码」。两边共用这一份
 * 语句，才不会出现「保存成功了、worker 读不到」——那种分叉在列表页上完全看不出来。
 *
 * ## 为什么不用 ts-grm 模型
 *
 * 这张表的读法只有三种（按 id、按协议、全部启用行），写侧是「按主版本号条件更新」。
 * 模型声明会多一层描述符到模型的投影，而投影的方言归一（布尔、时间戳、大整数）
 * 在这里一个都用不上 —— `id` 是 UUID 字符串、`enabled` 是 0/1 整数、时间列只回显。
 * `runtime_plugin` 的持久化端口是同一判据（见 `system-plugin-registry`）。
 *
 * ## 方言差异只有占位符一处
 *
 * `placeholderOf()` 按连接的 `placeholder` 给 `$1` 或 `?`。手写 `?` 在 sql.js 上
 * 永远绿、到 PostgreSQL 上是 42601 语法错 —— 所以每条语句的参数都从这里生成，
 * 两种方言各有一份真库用例（宿主 `backend-ts/tests/database/iot-driver-source.test.ts`）。
 * 时间列用 `CURRENT_TIMESTAMP` 由库赋值，避免 `new Date()` 被 pg 按 UTC 序列化后
 * 在东八区机器上差 8 小时。
 */
import { placeholderOf, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import type { RuntimeDriverDescriptor } from '../../shared/runtime-driver.ts'
import { parseStoredDescriptor } from './descriptor.ts'

/** 表名。与两条迁移文件里的 `iot_driver_source` 逐字一致。 */
const TABLE = 'iot_driver_source'

/**
 * 本模块需要的连接面。
 *
 * 收窄到 `connection`：它只读写一张表，签名上出现 `writes` / `models` / `transaction`
 * 就等于给下一次「顺手加个事务」留了口子（本表的写入都是单语句原子操作，不需要事务）。
 */
export type DriverSourceDbPort = Pick<Db, 'connection' | 'client'>

/** 一行（未解析声明）。读侧唯一的原始形状。 */
export interface DriverSourceRow {
  readonly id: string
  readonly protocol: string
  readonly name: string
  readonly source: string
  readonly descriptor: string
  readonly enabled: number
  readonly version: number
  readonly hash: string
  readonly create_time: string
  readonly update_time: string
}

/** 一行 → 可直接交给 `loadDriverSource` 的装载描述。 */
export interface EnabledDriverSource {
  readonly id: string
  readonly protocol: string
  readonly name: string
  readonly source: string
  readonly descriptor: RuntimeDriverDescriptor
  readonly version: number
  readonly hash: string
}

/** 新建入参；`id` / 时间由库生成，`version` 从 1 起。 */
export interface NewDriverSource {
  readonly id: string
  readonly protocol: string
  readonly name: string
  readonly source: string
  readonly descriptor: string
  readonly hash: string
}

/**
 * 更新入参。
 *
 * `expectedVersion` 是**读取时**的版本号，不是新版本号：新版本号由 SQL 里的
 * `version + 1` 算，进程不参与。两个浏览器同时编辑时，后提交的那次拿到 0 行，
 * service 据此报 409 —— 用「先读再写」的两次往返判不出这件事（读到同一份、各自 +1）。
 */
export interface DriverSourceUpdate {
  readonly id: string
  readonly protocol: string
  readonly name: string
  readonly source: string
  readonly descriptor: string
  readonly hash: string
  /** 源码是否变了；没变就不推版本、不动启用状态。 */
  readonly sourceChanged: boolean
  readonly expectedVersion: number
}

export class DriverSourceStoreError extends Error {
  constructor(readonly kind: 'notFound' | 'versionConflict' | 'duplicateProtocol', message: string) {
    super(message)
    this.name = 'DriverSourceStoreError'
  }
}

/** 参数占位符工厂：每条语句从 1 起。 */
function slots(port: DriverSourceDbPort): (index: number) => string {
  const style = port.connection().placeholder
  return (index) => placeholderOf(style, index)
}

/** 时间列归一到字符串（sql.js 回 TEXT、pg 回 Date）。列表只回显，不做时区换算。 */
function timeText(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'number') return new Date(value).toISOString()
  return value === null || value === undefined ? '' : String(value)
}

function rowOf(raw: Record<string, unknown>): DriverSourceRow {
  return {
    id: String(raw.id ?? ''),
    protocol: String(raw.protocol ?? ''),
    name: String(raw.name ?? ''),
    source: String(raw.source ?? ''),
    descriptor: String(raw.descriptor ?? ''),
    enabled: Number(raw.enabled ?? 0),
    version: Number(raw.version ?? 0),
    hash: String(raw.hash ?? ''),
    create_time: timeText(raw.create_time),
    update_time: timeText(raw.update_time),
  }
}

const COLUMNS = 'id, protocol, name, source, descriptor, enabled, version, hash, create_time, update_time'

/** 全部行，按协议升序（页面再按族与运行期优先重排；运行期行之间没有用户可排的字段）。 */
export async function listDriverSourceRows(db: DriverSourceDbPort): Promise<DriverSourceRow[]> {
  const { rows } = namedResultOf<Record<string, unknown>>(await db.client().rawSql(
    `SELECT ${COLUMNS} FROM ${TABLE} ORDER BY protocol ASC, id ASC`,
  ))
  return rows.map(rowOf)
}

/** 按 id 取一行；不存在回 `null`。 */
export async function findDriverSourceRow(db: DriverSourceDbPort, id: string): Promise<DriverSourceRow | null> {
  const p = slots(db)
  const { rows } = namedResultOf<Record<string, unknown>>(await db.client().rawSql(
    `SELECT ${COLUMNS} FROM ${TABLE} WHERE id = ${p(1)}`,
    [id],
  ))
  const first = rows[0]
  return first === undefined ? null : rowOf(first)
}

/** 按协议取一行；不存在回 `null`。 */
export async function findDriverSourceRowByProtocol(
  db: DriverSourceDbPort,
  protocol: string,
): Promise<DriverSourceRow | null> {
  const p = slots(db)
  const { rows } = namedResultOf<Record<string, unknown>>(await db.client().rawSql(
    `SELECT ${COLUMNS} FROM ${TABLE} WHERE protocol = ${p(1)}`,
    [protocol],
  ))
  const first = rows[0]
  return first === undefined ? null : rowOf(first)
}

/** 启用行，按协议升序。worker 的启动输入。 */
export async function listEnabledDriverSourceRows(db: DriverSourceDbPort): Promise<DriverSourceRow[]> {
  const { rows } = namedResultOf<Record<string, unknown>>(await db.client().rawSql(
    `SELECT ${COLUMNS} FROM ${TABLE} WHERE enabled <> 0 ORDER BY protocol ASC, id ASC`,
  ))
  return rows.map(rowOf)
}

/**
 * 启用的驱动源码 → 装载描述。
 *
 * ## 为什么坏数据要抛错，而不是跳过并继续启动
 *
 * 这一份是采集 worker 的启动输入。跳过一行坏数据，症状是「启用着的驱动没在采集」：
 * 目录里没有它、日志里也没有一句提示，点位全部 `bad` 而原因指向设备。抛错让
 * worker 起不来，运维在启动日志里直接看到协议名与坏在哪一列。
 *
 * 消息里带 `protocol`，因为 `id` 是 UUID —— 对着 UUID 去查库是一步多余的活。
 */
export async function loadEnabledDriverSources(db: DriverSourceDbPort): Promise<EnabledDriverSource[]> {
  const rows = await listEnabledDriverSourceRows(db)
  return rows.map((row) => {
    let descriptor: RuntimeDriverDescriptor
    try {
      descriptor = parseStoredDescriptor(row.descriptor, row.protocol)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`已启用的驱动 ${row.protocol} 的声明不可用：${message}`)
    }
    return {
      id: row.id,
      protocol: row.protocol,
      name: row.name,
      source: row.source,
      descriptor,
      version: row.version,
      hash: row.hash,
    }
  })
}

/**
 * 宽松版：坏声明**跳过**，其余照常返回。
 *
 * 请求侧目录只需要「哪些协议现在可被选择 / 匹配」，一条落库 JSON 损坏不应让
 * 组件下拉或整次装配保存 500。坏行仍会出现在驱动运行时阵列里并带 `validationError`，
 * 运维有明确的修复入口；采集 worker 则用严格版，不能静默少装一条。
 */
export async function loadEnabledDriverSourcesLenient(db: DriverSourceDbPort): Promise<EnabledDriverSource[]> {
  const rows = await listEnabledDriverSourceRows(db)
  const sources: EnabledDriverSource[] = []
  for (const row of rows) {
    try {
      const descriptor = parseStoredDescriptor(row.descriptor, row.protocol)
      sources.push({
        id: row.id,
        protocol: row.protocol,
        name: row.name,
        source: row.source,
        descriptor,
        version: row.version,
        hash: row.hash,
      })
    } catch {
      // 坏行由驱动运行时页的 validationError 单独暴露；这里保留其它可用协议。
    }
  }
  return sources
}

/**
 * 插入一行草稿（`enabled = 0`）。
 *
 * 新行恒为 **停用**：保存一个刚写完的驱动就让它进采集，等于把「编译通过」当成
 * 「设备协议正确」。启用是一条单独的、带二次确认的动作。
 *
 * 协议唯一冲突由唯一索引抛，不在这里预查 —— 预查与插入之间有窗口，两个并发请求
 * 都能查到「没有」。SQL 的约束才是判据，service 把 `23505` / `SQLITE_CONSTRAINT`
 * 翻成 409。这里**不吞**错误：吞掉之后「保存成功、列表里没有」比报错难查得多。
 */
export async function insertDriverSource(db: DriverSourceDbPort, input: NewDriverSource): Promise<void> {
  const p = slots(db)
  namedResultOf(await db.client().rawSql(
    `INSERT INTO ${TABLE} (id, protocol, name, source, descriptor, enabled, version, hash, create_time, update_time)`
    + ` VALUES (${p(1)}, ${p(2)}, ${p(3)}, ${p(4)}, ${p(5)}, 0, 1, ${p(6)}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [input.id, input.protocol, input.name, input.source, input.descriptor, input.hash],
  ))
}

/**
 * 更新一行（按主版本号条件更新）。
 *
 * 返回受影响行数：0 表示「读到之后有人改过」（或行被删了）。两种都由 service 报错，
 * 这里不再查一遍 —— 再查一次的结果仍然可能过期。
 *
 * 源码变化时 `enabled` 归 0：新源码没有被任何采集进程装载过，保留启用等于让下一次
 * worker 重启静默换实现。改名（源码不变）不推版本、不改变启用状态。
 */
export async function updateDriverSourceRow(
  db: DriverSourceDbPort,
  input: DriverSourceUpdate,
): Promise<number> {
  const p = slots(db)
  const result = input.sourceChanged
    ? namedResultOf(await db.client().rawSql(
      `UPDATE ${TABLE} SET name = ${p(1)}, protocol = ${p(2)}, source = ${p(3)}, descriptor = ${p(4)},`
      + ` hash = ${p(5)}, enabled = 0, version = version + 1, update_time = CURRENT_TIMESTAMP`
      + ` WHERE id = ${p(6)} AND version = ${p(7)}`,
      [input.name, input.protocol, input.source, input.descriptor, input.hash, input.id, input.expectedVersion],
    ))
    : namedResultOf(await db.client().rawSql(
      `UPDATE ${TABLE} SET name = ${p(1)}, protocol = ${p(2)}, descriptor = ${p(3)}, update_time = CURRENT_TIMESTAMP`
      + ` WHERE id = ${p(4)} AND version = ${p(5)}`,
      [input.name, input.protocol, input.descriptor, input.id, input.expectedVersion],
    ))
  return result.rowCount
}

/**
 * 置启用 / 停用。
 *
 * 条件里带 `version`：启用一个「界面打开后被别人改过」的行会把未验证的新源码装进
 * 采集，而那是所有者看不见的版本。0 行意味着需要刷新。
 */
export async function setDriverSourceEnabled(
  db: DriverSourceDbPort,
  id: string,
  enabled: boolean,
  expectedVersion: number,
): Promise<number> {
  const p = slots(db)
  const result = namedResultOf(await db.client().rawSql(
    `UPDATE ${TABLE} SET enabled = ${p(1)}, update_time = CURRENT_TIMESTAMP`
    + ` WHERE id = ${p(2)} AND version = ${p(3)}`,
    [enabled ? 1 : 0, id, expectedVersion],
  ))
  return result.rowCount
}

/** 删除一行；返回受影响行数。启用行的拒绝在 service 里判（它要先读原因）。 */
export async function deleteDriverSourceRow(db: DriverSourceDbPort, id: string): Promise<number> {
  const p = slots(db)
  const result = namedResultOf(await db.client().rawSql(
    `DELETE FROM ${TABLE} WHERE id = ${p(1)}`,
    [id],
  ))
  return result.rowCount
}
