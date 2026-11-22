import { FlywayError } from './errors.ts'
import type {
  FlywayErrorCode,
  FlywayErrorContext,
  HistoryRow,
  MigrationAnalysis,
  MigrationBundle,
  MigrationDatabase,
  MigrationDefinition,
  MigrationOptions,
  ParsedMigrationFilename,
} from './types.ts'

// 默认历史表名与 Flyway 保持一致。
export const DEFAULT_HISTORY_TABLE = 'flyway_schema_history'

// 第一行 UTF-8 BOM，只在逐行读取时移除一次。
const UTF8_BOM = '\uFEFF'

// CRC32 查表在模块初始化时确定性生成，不依赖 Bun 或 Node 扩展。
const CRC32_TABLE = createCrc32Table()

// 读取 SQL 时固定使用 UTF-8，和 Flyway 的文件读取行为一致。
const UTF8_ENCODER = new TextEncoder()

// 生成标准 CRC32 查表。
function createCrc32Table(): Uint32Array {
  const table = new Uint32Array(256)
  for (let index = 0; index < table.length; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      const mask = (value & 1) === 1 ? 0xedb88320 : 0
      value = (value >>> 1) ^ mask
    }
    table[index] = value >>> 0
  }
  return table
}

// 将未知详情稳定写入错误消息。
function formatErrorValue(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(value)
  }
  if (typeof value === 'bigint') {
    return value.toString()
  }
  if (value === undefined) {
    return 'undefined'
  }
  if (value === null) {
    return 'null'
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

// 创建同时保留结构化字段和可读上下文的 Flyway 错误。
function createFlywayError(
  code: FlywayErrorCode,
  action: string,
  context: FlywayErrorContext = {},
): FlywayError {
  const version = formatErrorValue(context.version)
  const description = formatErrorValue(context.description)
  const expected = formatErrorValue(context.expected)
  const actual = formatErrorValue(context.actual)
  const message = `${action} [version=${version}, description=${description}, expected=${expected}, actual=${actual}]`
  return new FlywayError(code, message, context)
}

// 校验数据库方言，防止适配器分派到未知实现。
function assertMigrationDatabase(database: string): asserts database is MigrationDatabase {
  if (database !== 'postgres' && database !== 'sqlite') {
    throw createFlywayError('validation', '不支持的迁移数据库', {
      expected: ['postgres', 'sqlite'],
      actual: database,
    })
  }
}

// 将版本中的下划线规范化为点号并验证每一段都是非负整数。
export function normalizeVersion(version: string): string {
  if (typeof version !== 'string' || version.length === 0) {
    throw createFlywayError('validation', '迁移版本无效', {
      expected: '由非负整数段组成的版本',
      actual: version,
    })
  }
  const normalized = version.replaceAll('_', '.')
  const segments = normalized.split('.')
  if (segments.length === 0 || segments.some((segment) => !/^\d+$/.test(segment))) {
    throw createFlywayError('validation', '迁移版本无效', {
      expected: '由非负整数段组成的版本',
      actual: version,
    })
  }
  return normalized
}

// 兼容英式拼写的版本规范化入口。
export const normaliseVersion = normalizeVersion

// 生成忽略前导零和尾零的版本比较键。
function versionSegments(version: string): bigint[] {
  const normalized = normalizeVersion(version)
  const segments = normalized.split('.').map((segment) => BigInt(segment))
  while (segments.length > 1 && segments.at(-1) === 0n) {
    segments.pop()
  }
  return segments
}

// 比较两个迁移版本，支持任意长度整数段及缺省零段。
export function compareVersions(left: string, right: string): -1 | 0 | 1 {
  const leftSegments = versionSegments(left)
  const rightSegments = versionSegments(right)
  const length = Math.max(leftSegments.length, rightSegments.length)
  for (let index = 0; index < length; index += 1) {
    const leftValue = leftSegments[index] ?? 0n
    const rightValue = rightSegments[index] ?? 0n
    if (leftValue < rightValue) {
      return -1
    }
    if (leftValue > rightValue) {
      return 1
    }
  }
  return 0
}

// 判断两个版本是否在语义上相等。
export function versionsEqual(left: string, right: string): boolean {
  return compareVersions(left, right) === 0
}

/**
 * 取路径最后一段。
 *
 * 不用 `node:path` 的 `basename`：本文件在**单机不分离**交付时会打进浏览器产物
 * （`backend-ts/src/browser-runtime.ts` → `migrateSqlite` → 本模块），而 Vite 会把
 * `node:path` 标注成「externalized for browser compatibility」，调用点变成
 * `undefined(...)`——症状是打开页面就抛 `basename is not a function`，且堆栈指向
 * 迁移引擎，看起来像「SQLite 迁移坏了」。
 *
 * 迁移脚本名只可能是 POSIX 形态（打包器给的是仓库内路径，`parseMigrationFilename`
 * 的另一半输入就是 `V1__x.sql` 这样的裸文件名），所以只需认 `/`。反斜杠**故意**不当
 * 分隔符：Windows 下的 Bun 打包器传入的也是 `/`，把 `\` 当分隔符反而会把
 * 文件名里合法的反斜杠吃掉。
 */
function basenameOf(filepath: string): string {
  const index = filepath.lastIndexOf('/')
  return index === -1 ? filepath : filepath.slice(index + 1)
}

// 解析 V/R 迁移脚本名，并规范化版本与描述。
export function parseMigrationFilename(filepath: string): ParsedMigrationFilename {
  if (typeof filepath !== 'string' || filepath.length === 0) {
    throw createFlywayError('validation', '迁移文件名无效', {
      expected: 'V<version>__<description>.sql 或 R__<description>.sql',
      actual: filepath,
    })
  }

  // 打包器传入绝对路径，只解析文件名；错误仍保留完整路径便于定位当前源文件。
  const filename = basenameOf(filepath)
  const repeatableMatch = /^R__(.+)\.sql$/i.exec(filename)
  if (repeatableMatch !== null) {
    const parsedDescription = repeatableMatch[1]
    if (parsedDescription === undefined) {
      throw createFlywayError('validation', '迁移文件名缺少描述', {
        expected: '非空 description',
        actual: filepath,
      })
    }
    const description = parsedDescription.replaceAll('_', ' ')
    if (description.trim().length === 0) {
      throw createFlywayError('validation', '迁移文件名缺少描述', {
        expected: '非空 description',
        actual: filepath,
      })
    }
    return {
      kind: 'repeatable',
      version: null,
      description,
      script: filename,
    }
  }

  const versionedMatch = /^V([0-9]+(?:[._][0-9]+)*)__(.+)\.sql$/i.exec(filename)
  if (versionedMatch !== null) {
    const rawVersion = versionedMatch[1]
    const parsedDescription = versionedMatch[2]
    if (rawVersion === undefined || parsedDescription === undefined) {
      throw createFlywayError('validation', '迁移文件名不完整', {
        expected: 'V<version>__<description>.sql',
        actual: filepath,
      })
    }
    const version = normalizeVersion(rawVersion)
    const description = parsedDescription.replaceAll('_', ' ')
    if (description.trim().length === 0) {
      throw createFlywayError('validation', '迁移文件名缺少描述', {
        version,
        expected: '非空 description',
        actual: filepath,
      })
    }
    return {
      kind: 'versioned',
      version,
      description,
      script: filename,
    }
  }

  throw createFlywayError('validation', '迁移文件名不符合 Flyway 规范', {
    expected: 'V<version>__<description>.sql 或 R__<description>.sql',
    actual: filepath,
  })
}

// 从 SQL 文本计算 Flyway 兼容的 signed int32 CRC32。
export function checksumFlyway(sql: string): number {
  if (typeof sql !== 'string') {
    throw createFlywayError('validation', '迁移 SQL 无效', {
      expected: 'string',
      actual: typeof sql,
    })
  }

  const rows = sql.split(/\r\n|\n|\r/)
  if (/\r\n$|\n$|\r$/.test(sql)) {
    rows.pop()
  }

  let checksum = 0xffffffff
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    let row = rows[rowIndex] ?? ''
    if (rowIndex === 0 && row.startsWith(UTF8_BOM)) {
      row = row.slice(UTF8_BOM.length)
    }
    const bytes = UTF8_ENCODER.encode(row)
    for (const byte of bytes) {
      checksum = (CRC32_TABLE[(checksum ^ byte) & 0xff] ?? 0) ^ (checksum >>> 8)
    }
  }
  return (checksum ^ 0xffffffff) | 0
}

// 校验单个迁移定义的文件名、SQL 和 checksum 是否自洽。
function validateMigrationDefinition(
  bundle: MigrationBundle,
  migration: MigrationDefinition,
): void {
  const version = migration.version
  const description = migration.description
  if (migration.kind !== 'versioned' && migration.kind !== 'repeatable') {
    throw createFlywayError('validation', '迁移类别无效', {
      version,
      description,
      expected: ['versioned', 'repeatable'],
      actual: migration.kind,
    })
  }
  if (typeof description !== 'string' || description.trim().length === 0) {
    throw createFlywayError('validation', '迁移描述不能为空', {
      version,
      description,
      expected: '非空 description',
      actual: description,
    })
  }
  if (typeof migration.sql !== 'string' || migration.sql.length === 0) {
    throw createFlywayError('validation', '迁移 SQL 不能为空', {
      version,
      description,
      expected: '非空 SQL',
      actual: migration.sql,
    })
  }
  if (!Number.isInteger(migration.checksum) || migration.checksum < -0x80000000 || migration.checksum > 0x7fffffff) {
    throw createFlywayError('validation', '迁移 checksum 必须是 signed int32', {
      version,
      description,
      expected: 'signed int32',
      actual: migration.checksum,
    })
  }
  const calculatedChecksum = checksumFlyway(migration.sql)
  if (migration.checksum !== calculatedChecksum) {
    throw createFlywayError('checksum', '迁移定义的 checksum 与 SQL 不一致', {
      version,
      description,
      expected: calculatedChecksum,
      actual: migration.checksum,
    })
  }
  if (migration.database !== undefined && migration.database !== bundle.database) {
    throw createFlywayError('validation', '迁移数据库与 bundle 不一致', {
      version,
      description,
      expected: bundle.database,
      actual: migration.database,
    })
  }

  const parsed = parseMigrationFilename(migration.script)
  if (parsed.kind !== migration.kind || parsed.description !== description) {
    throw createFlywayError('validation', '迁移元数据与脚本名不一致', {
      version,
      description,
      expected: {
        kind: migration.kind,
        description,
        version,
      },
      actual: parsed,
    })
  }
  if (migration.kind === 'versioned') {
    if (version === null || !versionsEqual(parsed.version ?? '', version)) {
      throw createFlywayError('validation', '版本迁移缺少有效版本', {
        version,
        description,
        expected: parsed.version,
        actual: version,
      })
    }
    return
  }
  if (version !== null) {
    throw createFlywayError('validation', 'repeatable 迁移的版本必须为 null', {
      version,
      description,
      expected: null,
      actual: version,
    })
  }
}

// 校验整个 bundle 的数据库、版本重复和 repeatable 描述重复。
export function validateMigrationBundle(bundle: MigrationBundle): void {
  if (bundle === null || typeof bundle !== 'object') {
    throw createFlywayError('validation', '迁移 bundle 无效', {
      expected: 'MigrationBundle',
      actual: bundle,
    })
  }
  assertMigrationDatabase(bundle.database)
  if (!Array.isArray(bundle.migrations)) {
    throw createFlywayError('validation', '迁移 bundle 缺少 migrations', {
      expected: 'MigrationDefinition[]',
      actual: bundle.migrations,
    })
  }

  const versions = new Map<string, MigrationDefinition>()
  const repeatableDescriptions = new Set<string>()
  for (const migration of bundle.migrations) {
    validateMigrationDefinition(bundle, migration)
    if (migration.kind === 'versioned') {
      const version = migration.version
      if (version === null) {
        continue
      }
      const normalizedVersion = versionSegments(version).join('.')
      const previous = versions.get(normalizedVersion)
      if (previous !== undefined) {
        throw createFlywayError('duplicate', '版本迁移重复', {
          version,
          description: migration.description,
          expected: previous.script,
          actual: migration.script,
        })
      }
      versions.set(normalizedVersion, migration)
      continue
    }
    if (repeatableDescriptions.has(migration.description)) {
      throw createFlywayError('duplicate', 'repeatable 迁移描述重复', {
        version: null,
        description: migration.description,
        expected: '唯一 repeatable description',
        actual: migration.script,
      })
    }
    repeatableDescriptions.add(migration.description)
  }
}

// 按 Flyway 顺序比较迁移：versioned 升序，repeatable 按描述排在最后。
export function compareMigrations(
  left: MigrationDefinition,
  right: MigrationDefinition,
): number {
  if (left.kind !== right.kind) {
    return left.kind === 'versioned' ? -1 : 1
  }
  if (left.kind === 'versioned' && right.kind === 'versioned') {
    const versionOrder = compareVersions(left.version ?? '', right.version ?? '')
    if (versionOrder !== 0) {
      return versionOrder
    }
  }
  if (left.description !== right.description) {
    return left.description < right.description ? -1 : 1
  }
  if (left.script === right.script) {
    return 0
  }
  return left.script < right.script ? -1 : 1
}

// 返回不修改输入数组的稳定迁移排序。
export function sortMigrations(
  migrations: readonly MigrationDefinition[],
): MigrationDefinition[] {
  return [...migrations].sort(compareMigrations)
}

// 返回一组版本中语义最大的版本并保留原文本表示。
export function maxVersion(
  rows: readonly { readonly version: string | null }[],
): string | null {
  let maximum: string | null = null
  for (const row of rows) {
    if (row.version === null) {
      continue
    }
    if (maximum === null || compareVersions(row.version, maximum) > 0) {
      maximum = row.version
    }
  }
  return maximum
}

// 读取 rank 最大的历史行。
function latestHistoryRow(rows: readonly HistoryRow[]): HistoryRow | undefined {
  let latest: HistoryRow | undefined
  for (const row of rows) {
    if (latest === undefined || row.installedRank > latest.installedRank) {
      latest = row
    }
  }
  return latest
}

// 把成功标志兼容为严格布尔值。
function normalizeSuccess(value: unknown, fieldName: string): boolean {
  if (value === true || value === 1 || value === '1' || value === 'true') {
    return true
  }
  if (value === false || value === 0 || value === '0' || value === 'false') {
    return false
  }
  throw createFlywayError('validation', '历史表 success 字段无效', {
    expected: 'boolean、0/1 或 true/false',
    actual: { field: fieldName, value },
  })
}

// 把数据库返回的 checksum 兼容为 null、数字或带符号整数。
function normalizeChecksum(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null
  }
  const parsed = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isInteger(parsed) || parsed < -0x80000000 || parsed > 0x7fffffff) {
    throw createFlywayError('validation', '历史表 checksum 字段无效', {
      expected: 'null 或 signed int32',
      actual: value,
    })
  }
  return parsed
}

// 把数据库数字字段兼容为整数。
function normalizeInteger(value: unknown, fieldName: string): number {
  if (typeof value === 'string' && value.trim().length === 0) {
    throw createFlywayError('validation', `历史表 ${fieldName} 字段无效`, {
      expected: 'integer',
      actual: value,
    })
  }
  const parsed = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isInteger(parsed)) {
    throw createFlywayError('validation', `历史表 ${fieldName} 字段无效`, {
      expected: 'integer',
      actual: value,
    })
  }
  return parsed
}

// 把字符串字段兼容为未裁剪的非空文本。
function normalizeString(value: unknown, fieldName: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && value.length === 0)) {
    throw createFlywayError('validation', `历史表 ${fieldName} 字段无效`, {
      expected: allowEmpty ? 'string' : '非空 string',
      actual: value,
    })
  }
  return value
}

// 将 snake_case、camelCase 或大小写变体统一成可直接读取的历史行。
export function normaliseHistoryRow(input: Record<string, unknown>): HistoryRow {
  if (input === null || typeof input !== 'object') {
    throw createFlywayError('validation', '历史表行无效', {
      expected: 'Record<string, unknown>',
      actual: input,
    })
  }
  const fields = new Map<string, unknown>()
  for (const [key, value] of Object.entries(input)) {
    fields.set(key.replaceAll('_', '').toLowerCase(), value)
  }
  const read = (key: string): unknown => fields.get(key)
  const rawVersion = read('version')
  const rawInstalledOn = read('installedon')
  if (!(rawInstalledOn instanceof Date) && typeof rawInstalledOn !== 'string') {
    throw createFlywayError('validation', '历史表 installed_on 字段无效', {
      expected: 'Date 或 string',
      actual: rawInstalledOn,
    })
  }
  return {
    installedRank: normalizeInteger(read('installedrank'), 'installed_rank'),
    version: rawVersion === null || rawVersion === undefined ? null : normalizeVersion(String(rawVersion)),
    description: normalizeString(read('description'), 'description'),
    type: normalizeString(read('type'), 'type'),
    script: normalizeString(read('script'), 'script'),
    checksum: normalizeChecksum(read('checksum')),
    installedBy: normalizeString(read('installedby'), 'installed_by'),
    installedOn: rawInstalledOn,
    executionTime: normalizeInteger(read('executiontime'), 'execution_time'),
    success: normalizeSuccess(read('success'), 'success'),
  }
}

// 兼容美式拼写的历史行规范化入口。
export const normalizeHistoryRow = normaliseHistoryRow

// 分析 pending、missing、future，并完成 Flyway 兼容校验。
export function analyzeMigrations(
  bundle: MigrationBundle,
  history: readonly HistoryRow[],
  options: MigrationOptions = {},
): MigrationAnalysis {
  validateMigrationBundle(bundle)
  const rows = history.map((row) => normaliseHistoryRow({ ...row }))
  const failed = rows.find((row) => !row.success)
  if (failed !== undefined) {
    throw createFlywayError('failed', '历史表包含失败迁移', {
      version: failed.version,
      description: failed.description,
      expected: true,
      actual: failed.success,
    })
  }

  const migrations = sortMigrations(bundle.migrations)
  const bundleVersions = migrations.filter((migration) => migration.kind === 'versioned')
  const bundleMaximum = maxVersion(bundleVersions)
  const missing: HistoryRow[] = []
  const future: HistoryRow[] = []
  for (const row of rows) {
    if (row.version === null) {
      continue
    }
    const knownVersion = bundleVersions.some((migration) => versionsEqual(migration.version ?? '', row.version ?? ''))
    if (knownVersion) {
      continue
    }
    if (bundleMaximum !== null && compareVersions(row.version, bundleMaximum) > 0) {
      future.push(row)
      continue
    }
    missing.push(row)
  }

  const pending: MigrationDefinition[] = []
  for (const migration of migrations) {
    if (migration.kind === 'versioned') {
      const version = migration.version ?? ''
      const matchingRows = rows.filter((row) => row.version !== null && versionsEqual(row.version, version))
      const applied = latestHistoryRow(matchingRows)
      if (applied === undefined) {
        pending.push(migration)
        continue
      }
      if (applied.checksum !== migration.checksum) {
        throw createFlywayError('checksum', '已应用版本迁移的 checksum 不一致', {
          version: migration.version,
          description: migration.description,
          expected: migration.checksum,
          actual: applied.checksum,
        })
      }
      continue
    }

    const matchingRows = rows.filter((row) => row.version === null && row.description === migration.description)
    const applied = latestHistoryRow(matchingRows)
    if (applied === undefined || applied.checksum !== migration.checksum) {
      pending.push(migration)
    }
  }

  if (options.ignoreMissing !== true) {
    if (missing.length > 0) {
      const firstMissing = missing[0]
      throw createFlywayError('missing', '数据库中的迁移文件缺失', {
        version: firstMissing?.version ?? null,
        description: firstMissing?.description ?? null,
        expected: 'bundle 中存在对应版本',
        actual: firstMissing?.version ?? null,
      })
    }
  }

  // `future`（历史里有、bundle 里没有且版本更高）**默认忽略**，不是错误。
  //
  // 这是 Flyway 的默认口径：`ignoreMigrationPatterns` 缺省值就是 `*:future`，
  // Kotlin 宿主 `DatabaseRuntime.migrate()` 只在 `migrationIgnoreMissing=true` 时
  // 显式把它和 `*:missing` 一起写进配置 —— 也就是说无论在哪个分支，reference
  // 实现都不会因为「数据库比当前制品新」而拒绝启动。
  //
  // 直接抛 `future` 会把退版路径变成不可用：生产库已被新版本迁移过（或同库被热修
  // 分支迁移过），再部署一个版本号更低的制品就再也起不来，而它的待执行迁移完全合法。
  // 更糟的是这会把 `outOfOrder` 开关架空 —— 只要历史里存在更高版本，乱序迁移
  // 根本没机会被判定，而宿主默认 `migrationOutOfOrder=true` 正是为了跑这类迁移。
  //
  // 忽略历史行不等于放过它：这些版本仍要计入「已应用最高版本」，乱序判定照样生效
  // （见下面的 `maximumApplied`）。想确认「我是否落后于数据库」请读返回的 `future`。

  if (options.outOfOrder !== true) {
    // 乱序比较必须包含 `future` 行：Flyway 判乱序看的是历史表里已应用的最高版本，
    // 而不是「本地能解析的最高版本」。把 future 排除掉会让「库已到 V10、制品只到
    // V1」这类真实退版/热修场景静默通过乱序检查。
    const maximumApplied = maxVersion(rows)
    if (maximumApplied !== null) {
      const outOfOrder = pending.find(
        (migration) =>
          migration.kind === 'versioned' &&
          migration.version !== null &&
          compareVersions(migration.version, maximumApplied) < 0,
      )
      if (outOfOrder !== undefined) {
        throw createFlywayError('validation', '检测到乱序迁移', {
          version: outOfOrder.version,
          description: outOfOrder.description,
          expected: `版本不小于 ${maximumApplied}`,
          actual: outOfOrder.version,
        })
      }
    }
  }

  return {
    pending,
    missing,
    future,
  }
}

// 计算下一条 Flyway 历史记录应使用的 installed_rank。
export function nextInstalledRank(history: readonly HistoryRow[]): number {
  let maximum = 0
  for (const row of history) {
    if (!Number.isInteger(row.installedRank)) {
      throw createFlywayError('validation', 'installed_rank 必须是整数', {
        version: row.version,
        description: row.description,
        expected: 'integer',
        actual: row.installedRank,
      })
    }
    maximum = Math.max(maximum, row.installedRank)
  }
  return maximum + 1
}

// 校验标识符中的控制字符，拒绝无法安全写进 SQL 的输入。
function validateIdentifier(identifier: string, label: string): void {
  if (
    typeof identifier !== 'string' ||
    identifier.length === 0 ||
    identifier.includes('\0') ||
    /[\u0000-\u001f\u007f]/.test(identifier)
  ) {
    throw createFlywayError('validation', `${label} 标识符无效`, {
      expected: '不含控制字符的非空标识符',
      actual: identifier,
    })
  }
}

// 使用双引号包裹标识符，并通过双写内部引号完成安全转义。
export function quoteIdentifier(identifier: string, label = 'SQL'): string {
  validateIdentifier(identifier, label)
  return `"${identifier.replaceAll('"', '""')}"`
}

// 生成 PostgreSQL 或 SQLite 的历史表限定名。
export function historyTableIdentifier(
  database: MigrationDatabase,
  table = DEFAULT_HISTORY_TABLE,
  schema?: string,
): string {
  assertMigrationDatabase(database)
  const quotedTable = quoteIdentifier(table, '历史表')
  if (database === 'postgres' && schema !== undefined) {
    const quotedSchema = quoteIdentifier(schema, 'schema')
    return `${quotedSchema}.${quotedTable}`
  }
  return quotedTable
}

// 生成与 Flyway 历史表字段兼容的 PostgreSQL 或 SQLite DDL。
export function createHistoryTableSql(
  database: MigrationDatabase,
  table = DEFAULT_HISTORY_TABLE,
  schema?: string,
): string {
  assertMigrationDatabase(database)
  const qualifiedTable = historyTableIdentifier(database, table, schema)
  // 索引名**不能**带 schema 限定。PostgreSQL 的 `CREATE INDEX` 语法里
  // `index_name` 只能是标识符，不接受 `schema.name`：
  //   CREATE INDEX IF NOT EXISTS "public"."flyway_schema_history_s_idx" ON ...
  //   → ERROR: syntax error at or near "." (SQLSTATE 42601)
  // 索引本来就会自动建在表所在的 schema 里，所以 `ON "public"."t"` 已经决定了位置。
  // 之前拼成 schema 限定，只要 `DB_SCHEMA` 非空（默认就是 `public`）就必然失败 ——
  // 而单元测试只比对 SQL 文本、不真正执行，所以一直没暴露。
  const indexName = quoteIdentifier(`${table}_s_idx`, '历史表索引')
  const primaryKeyName = quoteIdentifier(`${table}_pk`, '历史表主键')

  return [
    `CREATE TABLE IF NOT EXISTS ${qualifiedTable} (`,
    '  "installed_rank" INT NOT NULL,',
    '  "version" VARCHAR(50),',
    '  "description" VARCHAR(200) NOT NULL,',
    '  "type" VARCHAR(20) NOT NULL,',
    '  "script" VARCHAR(1000) NOT NULL,',
    '  "checksum" INT,',
    '  "installed_by" VARCHAR(100) NOT NULL,',
    '  "installed_on" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,',
    '  "execution_time" INT NOT NULL,',
    '  "success" BOOLEAN NOT NULL,',
    `  CONSTRAINT ${primaryKeyName} PRIMARY KEY ("installed_rank")`,
    ');',
    `CREATE INDEX IF NOT EXISTS ${indexName} ON ${qualifiedTable} ("success");`,
  ].join('\n')
}

// 把迁移 SQL 原样交给执行器，绝不按分号拆分语句。
export async function executeMigrationSql<T>(
  migration: MigrationDefinition,
  executor: (sql: string) => Promise<T> | T,
): Promise<T> {
  try {
    return await executor(migration.sql)
  } catch (cause) {
    const actual = cause instanceof Error ? cause.message : cause
    throw createFlywayError('execution', `迁移 SQL 执行失败：${migration.script}`, {
      version: migration.version,
      description: migration.description,
      expected: '整段迁移 SQL 成功执行',
      actual,
    })
  }
}
