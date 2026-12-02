// 图元定义的**唯一运行时来源**：真实的 SQLite 迁移链。
//
// 为什么是「执行迁移」而不是「读夹具 JSON」：
//   * 图元几何是数据，事实源在数据库（`iot_scada_asset`，`kind='SYMBOL'`）；源码树里
//     不允许再有 JSON 副本 —— 两份副本必然漂移，而漂移的症状是「单测全绿、画布上少一个图元」。
//   * 这里跑的是 `studio/migrations/sqlite/**` 的**全部** `.sql`（72 份），与 Flyway 同序，
//     所以拿到的就是生产库里那一份内容（含 `V20261120` 的修订），而不是另一份手抄。
//
// 边界：
//   * **Node-only**（`node:fs` + `node:sqlite`）。前端与浏览器探针不许 import 本文件，
//     它们走宿主 HTTP（`/symbol-fixtures.json`，由 `ui/scripts/scada/symbol-fixtures-plugin.mjs`
//     用同一个加载器生成）。
//   * 只导出「读」：没有写库、没有建表逻辑，迁移 SQL 本身是唯一 DDL 来源。
//   * 结果按进程缓存：一份迁移链约 200ms，7 个测试各跑一次可以接受，同一进程内重复调用不该重跑。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 四批工业图元的资产 id 起点（与 `scripts/scada-symbols/seed-format.mjs` 的 `SEED_BATCHES` 同源）。 */
export const SYMBOL_BATCH_RANGES = Object.freeze({
  1: Object.freeze({ from: 681511170000000001n, to: 681511170000001001n }),
  2: Object.freeze({ from: 681511170000001001n, to: 681511170000002001n }),
  3: Object.freeze({ from: 681511170000002001n, to: 681511170000003001n }),
  4: Object.freeze({ from: 681511170000003001n, to: 681511170000009001n }),
})

const catalogDir = dirname(fileURLToPath(import.meta.url))
/** `studio/` 根：catalog → frontend → canvas-kernel → components → common → packages → studio。 */
export const STUDIO_ROOT = resolve(catalogDir, '../../../../../..')

function walkSql(dir, acc = []) {
  if (!existsSync(dir)) return acc
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walkSql(path, acc)
    else if (entry.name.endsWith('.sql')) acc.push(path)
  }
  return acc
}

/** Flyway 顺序：`V<date>_<time>` 升序，`R__` 之类的可重复迁移排在最后。 */
function versionKey(file) {
  const base = file.slice(file.lastIndexOf('/') + 1)
  const versioned = /^V(\d{8})_(\d{6})/.exec(base)
  return versioned ? `${versioned[1]}${versioned[2]}` : `Z${base}`
}

/** `studio/migrations/sqlite` 下全部迁移文件，按版本排序。 */
export function sqliteMigrationFiles(root = STUDIO_ROOT) {
  const dir = process.env.SYMBOL_MIGRATIONS_DIR
    ? resolve(process.env.SYMBOL_MIGRATIONS_DIR)
    : join(root, 'migrations/sqlite')
  return walkSql(dir).sort((left, right) => {
    const a = versionKey(left)
    const b = versionKey(right)
    return a < b ? -1 : a > b ? 1 : 0
  })
}

let chainCache = null

/**
 * 在内存库里把整条 SQLite 迁移链跑一遍。
 *
 * `PRAGMA foreign_keys = OFF` 是必须的：迁移是按 Kotlin 时代的表顺序写的，部分
 * `REFERENCES` 指向那时还不存在的表；Flyway 在生产上也只在事务内按序执行，不靠
 * 即时外键校验。关掉之后**只影响这次内存回放**，不碰任何真实库。
 */
async function openDatabase() {
  if (chainCache) return chainCache
  const files = sqliteMigrationFiles()
  if (files.length === 0) {
    throw new Error(`找不到 SQLite 迁移（${join(STUDIO_ROOT, 'migrations/sqlite')}）`)
  }
  // 动态 import：本模块被 Node/Bun 的测试入口加载时不需要预装任何驱动，
  // 而浏览器构建器在静态分析阶段会把它当成 `node:` 依赖并拒绝——所以模块本身
  // 只由 Node 侧的测试/脚本 import（见文件头的「Node-only」）。
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
  for (const file of files) db.exec(readFileSync(file, 'utf8'))
  chainCache = db
  return db
}

/**
 * 从数据库读图元：默认四批全读（与生产图库一致），可用 `batches` 限定。
 *
 * 返回形状与图元协议一致（`code` / `name` 是表列，其余来自 `content` 列），
 * 因此调用方不需要知道「库里怎么拆列」。
 */
export async function loadSymbolsFromDatabase(options = {}) {
  const batches = options.batches ?? [1, 2, 3, 4]
  const ranges = batches.map((id) => {
    const range = SYMBOL_BATCH_RANGES[id]
    if (!range) throw new Error(`没有第 ${id} 批图元（现有 ${Object.keys(SYMBOL_BATCH_RANGES).join('/')}）`)
    return range
  })
  const db = await openDatabase()
  const rows = db
    .prepare(
      "SELECT CAST(id AS TEXT) AS id, code, name, content FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0 ORDER BY id",
    )
    .all()
  const symbols = []
  for (const row of rows) {
    const id = BigInt(row.id)
    if (!ranges.some((range) => id >= range.from && id < range.to)) continue
    symbols.push({ ...JSON.parse(row.content), code: row.code, name: row.name })
  }
  return symbols
}

/** 单批读取（测试里最常用）。 */
export function loadSymbolBatch(id) {
  return loadSymbolsFromDatabase({ batches: [id] })
}
