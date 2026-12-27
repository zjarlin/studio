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
 *
 * ## 写侧走 ts-grm 0.0.15 的 DML（`createInsert` / `createUpdate` / `createDelete`）
 *
 * 读侧仍是固定列的手写 `SELECT`（按 id / 按协议 / 启用行三条）。写侧是「不普通」的
 * 形状，DML 才能表达清楚：
 *
 * | 写 | 形状 | 为什么不用 `runtime-crud` |
 * | --- | --- | --- |
 * | `insertDriverSource` | 列集合由模型给出、`enabled = 0` / `version = 1` 常量、时间列交给库默认 | 不是「按描述符端口」的普通插入；这里表本身没有描述符 |
 * | `updateDriverSourceRow` | `WHERE id = ? AND version = ?`、`version = version + 1` | 条件不是主键，且值是库侧表达式（`t.version.plus(1)`） |
 * | `setDriverSourceEnabled` | 同上，只改 `enabled` / `update_time` | 乐观锁条件写 |
 * | `deleteDriverSourceRow` | 按 id 删 | 与其余写共用同一个模型 |
 *
 * 模型（{@link DRIVER_SOURCE_MODEL}）只在这张表自己身上：它不是系统域实体清单的
 * 成员，装配层不会替它 `registerModels()`。第一次写之前按需注册
 * （{@link ensureDriverSourceModel}），不依赖装配顺序。
 *
 * `update_time` 走库侧 `CURRENT_TIMESTAMP`（`dsl.native.str`），不是 JS
 * `new Date().toISOString()`：后者在 PG 的 `timestamp` 列上会按会话时区解释，
 * 东八区差 8 小时（见 `tgm-ext/backend/clock.ts` 的同一条判据）。两种方言里
 * `CURRENT_TIMESTAMP` 都表示 UTC 墙钟。
 */
import { dsl, model, prop } from '@ts-grm/core'
import { placeholderOf, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import type { RuntimeDriverDescriptor } from '../../shared/runtime-driver.ts'
import { parseStoredDescriptor } from './descriptor.ts'

/** 表名。与两条迁移文件里的 `iot_driver_source` 逐字一致。 */
const TABLE = 'iot_driver_source'

/**
 * 本表在 ts-grm 里的模型（写侧 DML 的第一参）。
 *
 * 列名一律显式给：`iot_driver_source` 的列名与 `model()` 默认的蛇形推导一致，
 * 但这里写死，免得「改一下模型名就改了列名」的静默漂移。
 *
 * - `enabled` 是 `integer` 不是 `boolean`：service 与页面都按 `0 / 1` 判。
 * - 时间列声明成 `varchar`：它们只在这张表上写，读侧走手写 SELECT 的文本归一。
 */
const DRIVER_SOURCE_MODEL_NAME = 'IotDriverSource'

export const DRIVER_SOURCE_MODEL = model(DRIVER_SOURCE_MODEL_NAME, 'id', class {
  id = prop.str(64)
  protocol = prop.str(255)
  name = prop.str(255)
  source = prop.text()
  descriptor = prop.text()
  enabled = prop.i32()
  version = prop.i32()
  hash = prop.str(255)
  createTime = prop.str(64)
  updateTime = prop.str(64)
})

/** 已注册过本表模型的 `Db` 实例（同一个 Db 只注册一次，避免反复重建客户端）。 */
const modelOwners = new WeakSet<object>()

/** 按需注册本表模型。用实例上的标记而不是模块级布尔：测试与宿主可能同时装多个 Db。 */
function ensureDriverSourceModel(db: DriverSourceDbPort): void {
  if (modelOwners.has(db)) return
  db.registerModels('iot-driver-source', [DRIVER_SOURCE_MODEL])
  modelOwners.add(db)
}

/** 库侧 `CURRENT_TIMESTAMP` 的 `set` 值；没有插值，直接交给 `dsl.native.str`。 */
const CURRENT_TIMESTAMP = dsl.native.str`CURRENT_TIMESTAMP`

/**
 * 本模块需要的连接面。
 *
 * 相比旧版多 `registerModels`：写侧走 DML 要模型对象。仍然不收 `writes` /
 * `models` / `transaction` —— 本表写入都是单语句原子操作，不需要事务。
 */
export type DriverSourceDbPort = Pick<Db, 'connection' | 'client' | 'registerModels'>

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
  ensureDriverSourceModel(db)
  const client = db.client()
  await client.execute(async () => {
    // 时间列不进列集合：DDL 的 `DEFAULT CURRENT_TIMESTAMP` 由库填（不用 JS
    // `new Date()`：PG 会按会话时区解释，东八区差 8 小时）。
    await client.createInsert(
      DRIVER_SOURCE_MODEL, 'id', 'protocol', 'name', 'source', 'descriptor', 'enabled', 'version', 'hash',
    )
      .row(input.id, input.protocol, input.name, input.source, input.descriptor, 0, 1, input.hash)
      .execute()
  })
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
  ensureDriverSourceModel(db)
  const client = db.client()
  return await client.execute(async () => {
    if (input.sourceChanged) {
      const updated = await client.createUpdate(DRIVER_SOURCE_MODEL, (u, t) => {
        u.set('name', input.name)
        u.set('protocol', input.protocol)
        u.set('source', input.source)
        u.set('descriptor', input.descriptor)
        u.set('hash', input.hash)
        u.set('enabled', 0)
        // 库侧 `version + 1`：两个并发编辑各读同一版、各自 +1 的话，第二次会用
        // 过期值覆盖 —— 这正是乐观锁要挡的。
        u.set('version', t.version.plus(1))
        u.set('updateTime', CURRENT_TIMESTAMP)
        u.where(t.id.eq(input.id), t.version.eq(input.expectedVersion))
      }).execute()
      return updated.affectedRowCount
    }
    const updated = await client.createUpdate(DRIVER_SOURCE_MODEL, (u, t) => {
      u.set('name', input.name)
      u.set('protocol', input.protocol)
      u.set('descriptor', input.descriptor)
      u.set('updateTime', CURRENT_TIMESTAMP)
      u.where(t.id.eq(input.id), t.version.eq(input.expectedVersion))
    }).execute()
    return updated.affectedRowCount
  })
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
  ensureDriverSourceModel(db)
  const client = db.client()
  return await client.execute(async () => {
    const updated = await client.createUpdate(DRIVER_SOURCE_MODEL, (u, t) => {
      u.set('enabled', enabled ? 1 : 0)
      u.set('updateTime', CURRENT_TIMESTAMP)
      u.where(t.id.eq(id), t.version.eq(expectedVersion))
    }).execute()
    return updated.affectedRowCount
  })
}

/** 删除一行；返回受影响行数。启用行的拒绝在 service 里判（它要先读原因）。 */
export async function deleteDriverSourceRow(db: DriverSourceDbPort, id: string): Promise<number> {
  ensureDriverSourceModel(db)
  const client = db.client()
  return await client.execute(async () => {
    const deleted = await client.createDelete(DRIVER_SOURCE_MODEL, (t) => t.id.eq(id)).execute()
    return deleted.affectedRowCount
  })
}
