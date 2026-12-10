import { describe, expect, spyOn, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import initSqlJs from 'sql.js'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { Db, GRM_DB } from '@zjarlin/grm-db/backend'
import { sqljsDriver } from '@zjarlin/grm-db/sqljs'
import { PLC_PROBE } from '@zjarlin/iot-driver-ui/backend'
import '@zjarlin/system-file-ui/backend'
import { OPERATION_EXECUTOR } from '../service/operation-execution-service.ts'
import { DEVICE_PREVIEW } from '../service/telemetry-query-service.ts'
import { CollectionWorker } from '../runtime/collection-worker.ts'
import { PUSH_INGESTION_LOCK_KEY } from '../runtime/push-ingestion-runtime.ts'
import { attachWorker, COLLECTION_LOCK_KEY, startWorker } from '../worker.ts'

/**
 * 采集选主的**接线**验收：`startWorker` 在真 `Db` 上会不会抢锁、待命会不会接班。
 *
 * 与 `leader.test.ts` 的分工：
 * 那边验循环本身的语义（用记账假锁编排时序），这边验「装配确实把它接上了」——
 * 也就是这一条最容易被改回去的缺陷：
 *
 * > `startWorker` 里没有 `tryLock` 调用，两个实例各自跑一份采集。
 *
 * 为什么必须真 `Db`：假 `Db` 上断言「调了 tryLock」只能证明有这一行代码，
 * 证明不了「第二个进程拿不到锁」。这里用 sql.js 的两条**同库连接**
 * （`withNaming()` 造出的视图共享同一份内存库）来模拟同进程两个实例 ——
 * 与 `grm-db/tests/lock.test.ts` 里 sql.js 那几条同一口径：它是进程内证据，
 * 跨进程证据由那边 PG 那半条承担。
 *
 * ## 为什么不跑真采集
 *
 * `CollectionWorker.tick()` 会轮询现场设备；即使装配为空也要开 plc4x。这里的判据
 * 是「谁在采集」，所以表里**不放任何装配行** —— 当选者的 tick 走一次空集合，
 * 正好把 `setup()` 的结果（`interrupted`）暴露出来，而不碰任何设备。
 */

const SCHEMA = `
CREATE TABLE iot_node (
  id INTEGER PRIMARY KEY,
  source_id INTEGER,
  tenant_id INTEGER,
  kind TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE iot_assembly_state (
  owner_id INTEGER PRIMARY KEY,
  revision TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE iot_operation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_node_id INTEGER NOT NULL,
  tenant_id INTEGER,
  request_key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  configuration_revision TEXT NOT NULL,
  kind TEXT NOT NULL,
  interaction_key TEXT NOT NULL,
  state TEXT NOT NULL,
  input TEXT,
  result TEXT,
  execution_token TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT 0,
  completed_at TIMESTAMP
);
CREATE TABLE iot_connection_collection_state (
  connection_id TEXT NOT NULL,
  device_node_id TEXT NOT NULL,
  configuration_revision TEXT NOT NULL,
  next_poll_at TIMESTAMP,
  failures INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (connection_id, device_node_id, configuration_revision)
);
CREATE TABLE iot_aggregate_latest (
  property_id TEXT PRIMARY KEY,
  device_node_id TEXT NOT NULL,
  sampled_at TIMESTAMP NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT,
  raw_value TEXT,
  quality TEXT NOT NULL,
  source_time TIMESTAMP,
  error TEXT
);
    CREATE TABLE iot_rule_telemetry_dispatch (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_node_id INTEGER NOT NULL,
      device_id INTEGER,
      tenant_id INTEGER,
      identifiers TEXT NOT NULL,
      samples TEXT,
      at_millis INTEGER NOT NULL,
      claim_token TEXT,
      lease_until INTEGER,
      dispatched_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000)
    );
    CREATE TABLE iot_rule_telemetry_dispatch_consume (
      dispatch_id INTEGER NOT NULL,
      rule_version_id INTEGER NOT NULL,
      tenant_id INTEGER,
      device_node_id INTEGER,
      state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
      claim_token TEXT,
      lease_until INTEGER,
      consumed_at INTEGER,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      PRIMARY KEY (dispatch_id, rule_version_id)
    );
CREATE TABLE iot_aggregate_telemetry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sampled_at TIMESTAMP NOT NULL,
  property_id TEXT NOT NULL,
  device_node_id TEXT NOT NULL,
  configuration_revision TEXT NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT,
  raw_value TEXT,
  quality TEXT NOT NULL,
  source_time TIMESTAMP,
  error TEXT,
  tenant_id INTEGER
);
`

/**
 * 在一条真实 sql.js 连接上装一个 `Db`（与宿主 `registerGrmModels` 同一条路径的简化版）。
 *
 * `shared` 传进来时**复用同一份内存库**：这正是「同进程两个实例」的形态 ——
 * 两条连接对象、同一张表（`grm-db` 的 sql.js 锁按库句柄分，见驱动注释）。
 */
async function openDb(shared?: RawDatabase): Promise<{
  readonly db: Db
  readonly raw: RawDatabase
  readonly dispose: () => Promise<void>
}> {
  const SQL = await initSqlJs()
  const raw = shared ?? new SQL.Database()
  // 驱动建连接时只认「已建好的句柄」（本包不 import sql.js：wasm 从哪来是宿主的决定）。
  const connection = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    sqlJsDatabase: raw,
  } as never)
  const root = new Context()
  const fiber = await root.plugin(Db, { driver: 'sqljs', options: { sqlJsDatabase: raw } as never })
  const db = root.grmDb as Db
  // 接管这条已经开好的连接：与宿主的 `prepareBusinessConnection → useConnection` 同形，
  // 于是 `db.connection('sqljs')` 拿到的就是我们刚建的那一条（而不是另建一份空库）。
  db.useConnection(connection)
  if (shared === undefined) {
    for (const statement of SCHEMA.split(';').map((item) => item.trim()).filter((item) => item.length > 0)) {
      await connection.query(statement)
    }
  }
  return { db, raw, dispose: async () => { await fiber.dispose() } }
}

type RawDatabase = Awaited<ReturnType<typeof initSqlJs>>['Database'] extends new (...args: never[]) => infer R ? R : never

/** 一条假的「遗留 RUNNING 指令」，用来证明 `setup()` 真的被执行了。 */
async function seedRunning(db: Db): Promise<void> {
  await db.connection('sqljs').query(
    `INSERT INTO iot_operation(device_node_id, tenant_id, request_key, request_digest, configuration_revision,
       kind, interaction_key, state, input, execution_token)
     VALUES (1, 1, 'k-1', 'd-1', '0', 'WRITE', 'temp', 'RUNNING', '{}', 'token-old')`,
  )
}

/**
 * **最后一条**指令的状态。
 *
 * 用「最后一条」而不是「第一条」：判据是「这一条 RUNNING 有没有被谁改动」，
 * 而先插进去的那些已经被在位者的 `setup()` 处理过了。取第一条的话，
 * 两条用例里断言的都是上一轮的结果 —— 从实例即使也跑了 `setup()` 照样绿，
 * 那正是要挡的那个缺陷。
 */
async function latestStateOf(db: Db): Promise<string> {
  const rows = await db.connection('sqljs').query<{ state: string }>(
    'SELECT state FROM iot_operation ORDER BY id DESC LIMIT 1',
  )
  return rows.rows[0]?.state ?? 'missing'
}

const QUIET = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
} as const

test('内嵌 worker 随容器子作用域启停：绑定试读和试连，卸载后释放选主锁', async () => {
  const { db, dispose } = await openDb()
  const root = new Context()
  try {
    await root.plugin(InversifyBackend)
    root.di.bindInstance(GRM_DB, db)
    await seedRunning(db)

    const fiber = await root.plugin({
      inject: ['di'],
      apply: (ctx: Context) => attachWorker(ctx, { logger: QUIET, retentionSweepIntervalMillis: null }),
    })
    expect(root.di.getAll(DEVICE_PREVIEW)).toHaveLength(1)
    expect(root.di.getAll(OPERATION_EXECUTOR)).toHaveLength(1)
    expect(root.di.getAll(PLC_PROBE)).toHaveLength(1)
    expect(await latestStateOf(db)).toBe('INTERRUPTED')
    expect(await db.tryLock(COLLECTION_LOCK_KEY, async () => true)).toBeNull()

    await fiber.dispose()
    expect(root.di.getAll(DEVICE_PREVIEW)).toHaveLength(0)
    expect(root.di.getAll(OPERATION_EXECUTOR)).toHaveLength(0)
    expect(root.di.getAll(PLC_PROBE)).toHaveLength(0)
    expect(await db.tryLock(COLLECTION_LOCK_KEY, async () => true)).toBe(true)
  } finally {
    await root.fiber.dispose()
    await dispose()
  }
})

describe('startWorker 启动失败清理', () => {
  test('推送接入选主失败时停止已启动采集并释放采集锁', async () => {
    const opened = await openDb()
    const failingPush = new Proxy(opened.db, {
      get(target, property, receiver) {
        if (property === 'tryLock') {
          return async <T>(key: string, block: () => Promise<T>): Promise<T | null> => {
            if (key === PUSH_INGESTION_LOCK_KEY) throw new Error('push lock failed')
            return await target.tryLock(key, block)
          }
        }
        const value = Reflect.get(target, property, receiver) as unknown
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const dispose = spyOn(CollectionWorker.prototype, 'dispose')
    try {
      await expect(startWorker(failingPush, {
        logger: QUIET,
        retentionSweepIntervalMillis: null,
      })).rejects.toThrow('push lock failed')
      expect(dispose).toHaveBeenCalledTimes(1)
      // catch 分支先停采集再关运行时，返回时采集锁必须已经释放。
      expect(await opened.db.tryLock(COLLECTION_LOCK_KEY, async () => true)).toBe(true)
    } finally {
      dispose.mockRestore()
      await opened.dispose()
    }
  })
})

describe('采集选主的接线（sql.js 同库两条连接 = 同进程两个实例）', () => {
  test('先起的是 leader：拿到锁、把遗留 RUNNING 收口为 INTERRUPTED、再进采集', async () => {
    const first = await openDb()
    try {
      await seedRunning(first.db)
      const worker = await startWorker(first.db, { logger: QUIET, retentionSweepIntervalMillis: null })
      try {
        expect(worker.role).toBe('leader')
        // `interrupted` 只在当选任期里算得出来：它是 `setup()` 的返回值。
        expect(worker.interrupted).toBe(1)
        expect(await latestStateOf(first.db)).toBe('INTERRUPTED')
        // 收口后的行必须带完成时间与可读原因；不能再被 worker 当成待办领取。
        const row = await first.db.connection('sqljs').query<{
          state: string; result: string | null; completed_at: unknown; execution_token: string | null
        }>(
          'SELECT state, result, completed_at, execution_token FROM iot_operation ORDER BY id DESC LIMIT 1',
        )
        expect(row.rows[0]?.state).toBe('INTERRUPTED')
        expect(String(row.rows[0]?.result)).toContain('未自动重试')
        expect(row.rows[0]?.completed_at).not.toBeNull()
        expect(row.rows[0]?.execution_token).toBe('token-old')
      } finally {
        await worker.dispose()
      }
    } finally {
      await first.dispose()
    }
  })

  test('后起的是 standby：不选主、**不碰** RUNNING（否则会抢走在位者正在下发的指令）', async () => {
    // 第二条连接必须是**同一份内存库**，否则「互斥」根本无从谈起。
    const first = await openDb()
    const second = await openDb(first.raw)
    try {
      await seedRunning(first.db)
      const leader = await startWorker(first.db, { logger: QUIET, retentionSweepIntervalMillis: null })
      try {
        const standby = await startWorker(second.db, { logger: QUIET, retentionSweepIntervalMillis: null })
        try {
          expect(leader.role).toBe('leader')
          expect(standby.role).toBe('standby')
          // 从实例的 `interrupted` 是 0，含义是「没做过」而不是「做过且为 0」。
          expect(standby.interrupted).toBe(0)
          expect(standby.requeued).toBe(0)

          // 硬判据：在位者跑着的时候再放一条 RUNNING，**谁都不该改它**。
          // 从实例若也跑 `setup()`，这条会被误标为 INTERRUPTED —— 而它在真实系统里
          // 正是「在位者刚领走、正在下发」的那条指令，误标会让在位者的终态写不回去。
          await seedRunning(first.db)
          await new Promise<void>((resolve) => setTimeout(resolve, 200))
          expect(await latestStateOf(first.db)).toBe('RUNNING')

          // 新的执行端口必须服从选主：待命实例拿到 HTTP 请求时不能替 leader
          // 下发指令。这里直接调它暴露的端口，断言那条 PENDING 一个都没被领走。
          const inserted = await first.db.connection('sqljs').query(
            `INSERT INTO iot_operation(device_node_id, tenant_id, request_key, request_digest,
               configuration_revision, kind, interaction_key, state, input)
             VALUES (1, 1, 'k-standby', 'd-standby', '0', 'WRITE', 'temp', 'PENDING', '{}')
             RETURNING id`,
          )
          const id = String((inserted.rows[0] as { id?: unknown } | undefined)?.id ?? '')
          expect(await standby.operations.executePending(id, '1')).toBe(false)
          const stillPending = await first.db.connection('sqljs').query<{ state: string }>(
            'SELECT state FROM iot_operation WHERE id = ?', [id],
          )
          expect(stillPending.rows[0]?.state).toBe('PENDING')
        } finally {
          await standby.dispose()
        }
      } finally {
        await leader.dispose()
      }
    } finally {
      await second.dispose()
      await first.dispose()
    }
  })

  test('leader 关停后 standby 接班：不需要人工重启', async () => {
    const first = await openDb()
    const second = await openDb(first.raw)
    try {
      const leader = await startWorker(first.db, { logger: QUIET, retentionSweepIntervalMillis: null })
      expect(leader.role).toBe('leader')
      const standby = await startWorker(second.db, {
        logger: QUIET,
        collectionRetryDelayMillis: 50,
        retentionSweepIntervalMillis: null,
      })
      expect(standby.role).toBe('standby')

      await leader.dispose()

      // 放一条 RUNNING：只有**接班任期里的 `setup()`** 会把它收口为 INTERRUPTED。
      // 判断依据落在「从实例真的当上并跑了 setup」上，而不是「它有没有重试」——
      // 后者在它接手之前就已经成立（它一直在重试）。
      await seedRunning(first.db)
      const deadline = Date.now() + 5_000
      let state = 'RUNNING'
      while (Date.now() < deadline) {
        state = await latestStateOf(first.db)
        if (state === 'INTERRUPTED') break
        await new Promise<void>((resolve) => setTimeout(resolve, 25))
      }
      // 不能是 PENDING：排回队列会让已经可能写过的设备指令再下发一次。
      expect(state).toBe('INTERRUPTED')
      await standby.dispose()
    } finally {
      await second.dispose()
      await first.dispose()
    }
  }, 20_000)

  test('锁键与 Kotlin 同名：迁移期 JVM 与 TS 混跑时两边互斥', () => {
    // 改这个常量就等于「两边都当选、同时采集」，而症状是重复落库 —— 不可逆。
    expect(COLLECTION_LOCK_KEY).toBe('iot.assembly.runtime')
  })
})
