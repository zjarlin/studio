// 工业图元种子的「格式约定」：生成器与校验脚本共用同一份实现。
//
// 拆出来是因为 `--check` 只能证明「产物与生成器一致」，证明不了「产物里的内容真的等于夹具」。
// 校验脚本必须能独立复算 content / digest / id，否则生成器写错了两边一起错，检查照样全绿。
//
// 分批：每批图元是一份独立夹具 + 一份独立迁移，身份区间不重叠。
// 已应用的迁移不可再改，所以「加一批图元」永远是新增一个批次，不是改第一批。
import { createHash } from 'node:crypto'

/** 资产 id 与历史 id 成对分配（历史 = 资产 + 1），改前缀等于改身份。 */
export const ASSET_ID_BASE = 681511170000000001n
/** 第二批身份起点：与第一批的 254×2 区间（…001–…508）错开，留出余量后从 …1001 起。 */
export const BATCH2_ID_BASE = 681511170000001001n
/** 第三批身份起点：第二批 108×2 的区间止于 …1215，从 …2001 起，留出近 400 对的余量。 */
export const BATCH3_ID_BASE = 681511170000002001n
/** 第四批身份起点：第三批 108×2 的区间止于 …2215，从 …3001 起，同样留出约 400 对的余量。 */
export const BATCH4_ID_BASE = 681511170000003001n
/** SQLite 单条 INSERT 的行数上限：SQLITE_MAX_COMPOUND_SELECT 默认 500，这里留足余量。 */
export const SQLITE_ROWS_PER_INSERT = 50
/** 图库上限（后端 ScadaAssetStore 同步校验）：种子超过它说明该改上限而不是静默截断。 */
export const CATALOG_LIMIT = 1000

export const MIGRATION_NAME = 'V20261117_010000__seed_industrial_symbols.sql'
export const BATCH2_MIGRATION_NAME = 'V20261118_010000__seed_industrial_symbols_batch2.sql'
export const BATCH3_MIGRATION_NAME = 'V20261118_020000__seed_industrial_symbols_batch3.sql'
export const BATCH4_MIGRATION_NAME = 'V20261119_010000__seed_industrial_symbols_batch4.sql'

/**
 * 批次清单：生成器、文本复算、SQLite 端到端都按这张表遍历，加一批只改这里。
 *
 * - `fixture` 是 studio 内的相对路径，**指向 `migrations/fixtures/scada-symbols/`**：
 *   凡是 JSON 一律不进源码树，夹具属于迁移事实源，与迁移同仓同目录维护；
 * - `sourceLabel` 是**冻结的历史标注**：已应用迁移头部注释里写的就是它，
 *   迁移不可回改，所以这份文本从此只用于生成时逐字节复现，不随夹具搬迁而变；
 * - `tempTable` / `dollarTag` 每批独立，避免「同一连接里连跑两批」时互相踩名。
 */
export const SEED_BATCHES = [
  {
    id: 1,
    fixture: 'migrations/fixtures/scada-symbols/industrial-symbols.json',
    sourceLabel: 'packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols.json',
    migration: MIGRATION_NAME,
    idBase: ASSET_ID_BASE,
    tempTable: 'industrial_symbols_seed',
    dollarTag: '$industrial_symbols$'
  },
  {
    id: 2,
    fixture: 'migrations/fixtures/scada-symbols/industrial-symbols-batch2.json',
    sourceLabel: 'packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols-batch2.json',
    migration: BATCH2_MIGRATION_NAME,
    idBase: BATCH2_ID_BASE,
    tempTable: 'industrial_symbols_seed_batch2',
    dollarTag: '$industrial_symbols_batch2$'
  },
  {
    id: 3,
    fixture: 'migrations/fixtures/scada-symbols/industrial-symbols-batch3.json',
    sourceLabel: 'packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols-batch3.json',
    migration: BATCH3_MIGRATION_NAME,
    idBase: BATCH3_ID_BASE,
    tempTable: 'industrial_symbols_seed_batch3',
    dollarTag: '$industrial_symbols_batch3$'
  },
  {
    id: 4,
    fixture: 'migrations/fixtures/scada-symbols/industrial-symbols-batch4.json',
    sourceLabel: 'packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols-batch4.json',
    migration: BATCH4_MIGRATION_NAME,
    idBase: BATCH4_ID_BASE,
    tempTable: 'industrial_symbols_seed_batch4',
    dollarTag: '$industrial_symbols_batch4$'
  }
]

/**
 * 修订批次：**已应用的迁移不可回改**，所以夹具里的小缺陷（位号基线差 1px、起名撞车）
 * 只能靠新迁移 `UPDATE` 修，不能改夹具 —— 改夹具会让 `check-seed-migrations` 对已上线的
 * 那一批立刻变红，那才是真正的漂移。
 *
 * 所以修订的**输入是冻结夹具 + 声明式差量**：`rename` 改名字，`parts[].set` 按部件 id 改字段，
 * content / digest / 字节数全部由 `contentOf` 重新派生，**绝不手抄几何**。
 * `base` 是冻结点：夹具一旦被改（哪怕只改一个空格），基点校验立刻报错，修订不会在无人察觉时变形。
 *
 * 修订 id 单独一段前缀：`REVISION_ID_BASE + 2i` 给历史行，避开所有资产 id 区间。
 */
export const REVISION_ID_BASE = 681511170000009001n
export const REVISION_MIGRATION_NAME = 'V20261120_010000__revise_industrial_symbols.sql'

export const REVISION_BATCHES = [
  {
    id: 1,
    migration: REVISION_MIGRATION_NAME,
    tempTable: 'industrial_symbols_revision1',
    dollarTag: '$industrial_symbols_revision$',
    /** 修订只对「种下后没人动过」的行生效；库内已是别的修订号说明有人改过，不覆盖。 */
    expectedRevision: 1,
    entries: [
      {
        source: 1,
        code: 'orp-meter',
        base: { bytes: 651, digest: 'ccdc667cf5831ddc', name: 'ORP 计' },
        rename: null,
        parts: [{ id: 'name', set: { y: 68 } }],
        rule: 'text-baseline-drift',
        reason:
          'ORP 计与 pH 计共用同一个分析仪表壳（ISA-5.1 惯例：分析仪都是同一个圈，靠位号区分），' +
          '几何相同不是缺陷；真缺陷是位号基线 pH y=68 / ORP y=67 差 1px，排版不齐。'
      },
      {
        source: 4,
        code: 'multi-disc-screw-press',
        base: { bytes: 1165, digest: '747c7632d2e01f85', name: '叠螺脱水机' },
        rename: '多盘式叠螺脱水机',
        parts: [],
        rule: 'name-dup',
        reason:
          '批 4 起名时撞了批 2 的 screw-press-dewatering（同分类 machines 同名「叠螺脱水机」），' +
          '两者画法不同（16 部件螺杆挤压 vs 8 部件多盘），是独立图元，只需把批 4 这条改名。'
      }
    ]
  }
]

/** 按编号取修订批次；找不到就抛错，避免静默什么都不做。 */
export function revisionBatchById(id) {
  const batch = REVISION_BATCHES.find((entry) => entry.id === id)
  if (!batch) throw new Error(`没有第 ${id} 个修订批次（现有 ${REVISION_BATCHES.map((entry) => entry.id).join('/')}）`)
  return batch
}

/**
 * 把一条声明式差量作用到冻结夹具上，返回新的图元定义（不改原对象）。
 * 按部件 `id` 定位而不是按下标：下标会随夹具重排漂移，id 是图元协议里的稳定标识。
 */
export function applyRevision(symbol, entry) {
  const next = JSON.parse(JSON.stringify(symbol))
  if (entry.rename) next.name = entry.rename
  for (const change of entry.parts ?? []) {
    const part = next.parts.find((candidate) => candidate.id === change.id)
    if (!part) throw new Error(`修订 ${entry.code} 指向不存在的部件 ${change.id}（现有 ${next.parts.map((p) => p.id).join('/')}）`)
    Object.assign(part, change.set)
  }
  return next
}

/**
 * 把修订批次展开成行：新 content / digest / 字节数由「冻结夹具 + 差量」派生。
 *
 * 校验点（都在生成期拦下，而不是等迁移跑到一半）：
 * - `base` 必须与冻结夹具**逐项相符**（字节 / 摘要 / 名称）——夹具被改过就说明「基点过期」；
 * - 差量必须真的改变点什么（空修订等于骗自己）；
 * - 同一修订批次里不许重复 code（两条差量改同一行会让「哪条生效」取决于顺序）。
 */
export function revisionRows(batch, fixtureById, options = {}) {
  const idBase = options.idBase ?? REVISION_ID_BASE
  if (!Array.isArray(batch.entries) || batch.entries.length === 0) {
    throw new Error(`修订批次 ${batch.id} 没有任何条目`)
  }
  const seen = new Set()
  return batch.entries.map((entry, ord) => {
    if (seen.has(entry.code)) throw new Error(`修订批次 ${batch.id} 里 ${entry.code} 出现两次`)
    seen.add(entry.code)
    const symbols = fixtureById.get(entry.source)
    if (!Array.isArray(symbols)) throw new Error(`修订 ${entry.code} 指向不存在的第 ${entry.source} 批夹具`)
    const baseSymbol = symbols.find((symbol) => symbol.code === entry.code)
    if (!baseSymbol) throw new Error(`第 ${entry.source} 批夹具里没有 ${entry.code}`)
    const baseContent = contentOf(baseSymbol)
    const baseBytes = Buffer.byteLength(baseContent, 'utf8')
    const baseDigest = digestOf(baseContent)
    if (entry.base) {
      const mismatch = []
      if (entry.base.bytes !== baseBytes) mismatch.push(`字节 ${entry.base.bytes}→${baseBytes}`)
      if (entry.base.digest !== baseDigest) mismatch.push(`摘要 ${entry.base.digest}→${baseDigest}`)
      if (entry.base.name !== baseSymbol.name) mismatch.push(`名称 ${entry.base.name}→${baseSymbol.name}`)
      if (mismatch.length) {
        throw new Error(
          `修订 ${entry.code} 的基点与冻结夹具不符（${mismatch.join('，')}）：夹具被改过，请先确认是不是改了已上线的批次`,
        )
      }
    }
    const revised = applyRevision(baseSymbol, entry)
    if (!revised.name || !String(revised.name).trim()) throw new Error(`修订 ${entry.code} 之后没有名称`)
    for (const field of ['code', 'name']) {
      if (/['$;]/.test(revised[field])) throw new Error(`修订 ${entry.code} 的 ${field} 含 SQL 敏感字符`)
    }
    const content = contentOf(revised)
    if (content === baseContent && revised.name === baseSymbol.name) {
      throw new Error(`修订 ${entry.code} 是空操作（名称与内容都没变）`)
    }
    return {
      ord,
      code: revised.code,
      name: revised.name,
      content,
      bytes: Buffer.byteLength(content, 'utf8'),
      digest: digestOf(content),
      /** 基点（冻结夹具原文）：迁移里的 `base_content` 必须逐字等于它。 */
      baseContent,
      baseBytes,
      baseDigest,
      baseName: baseSymbol.name,
      historyId: String(idBase + BigInt(ord) * 2n),
      rule: entry.rule,
      reason: entry.reason
    }
  })
}

/**
 * 修订行的**解析**：`(ord, 'code', 'name', 'digest', bytes, <content>, <base_content>, history_id)`。
 *
 * 不能复用种子行的正则：种子行是「内容后面就是 `)`」，修订行后面还有第二个内容列。
 * 解析失败一律返回 problem 而不是抛错 —— 校验器的职责是「把所有问题一次说完」，
 * 抛错只会让人修一条跑一次。
 *
 * @param {string} text 迁移文件原文
 * @param {'dollar'|'single'} quote PG 用 `$s$`、SQLite 用 `'`
 * @returns {{rows: Array<object>, problems: string[]}}
 */
export function parseRevisionRows(text, quote) {
  const problems = []
  const rows = []
  const terminator = quote === 'dollar' ? '$s$' : "'"
  const tuple = /\((\d+), '([^']*)', '([^']*)', '([^']*)', (\d+), /g
  for (const match of text.matchAll(tuple)) {
    const ord = Number(match[1])
    const start = match.index + match[0].length
    if (!text.startsWith(terminator, start)) {
      problems.push(`ord=${ord} 的 content 没有预期的引用符 ${terminator}`)
      continue
    }
    const contentStart = start + terminator.length
    const contentEnd = text.indexOf(terminator, contentStart)
    if (contentEnd < 0) {
      problems.push(`ord=${ord} 的 content 引用没有闭合`)
      continue
    }
    const afterContent = contentEnd + terminator.length
    if (text.slice(afterContent, afterContent + 2) !== ', ') {
      problems.push(`ord=${ord} 的 content 后面不是 ", "`)
      continue
    }
    const baseStart = afterContent + 2
    if (!text.startsWith(terminator, baseStart)) {
      problems.push(`ord=${ord} 的 base_content 没有预期的引用符 ${terminator}`)
      continue
    }
    const baseContentStart = baseStart + terminator.length
    const baseContentEnd = text.indexOf(terminator, baseContentStart)
    if (baseContentEnd < 0) {
      problems.push(`ord=${ord} 的 base_content 引用没有闭合`)
      continue
    }
    const tail = /^, (\d+)\)/.exec(text.slice(baseContentEnd + terminator.length))
    if (!tail) {
      problems.push(`ord=${ord} 的 history_id 缺失或格式不对`)
      continue
    }
    rows.push({
      ord,
      code: match[2],
      name: match[3],
      digest: match[4],
      bytes: Number(match[5]),
      content: text.slice(contentStart, contentEnd),
      baseContent: text.slice(baseContentStart, baseContentEnd),
      historyId: tail[1]
    })
  }
  return { rows, problems }
}

/** 第一个差异位置 + 两侧片段，长内容只截到差异点附近（给人看的定位，不是给机器看的）。 */
export function describeContentDiff(actual, expected) {
  const limit = Math.min(actual.length, expected.length)
  let at = 0
  while (at < limit && actual[at] === expected[at]) at++
  if (at === limit) return `长度不同（种子 ${actual.length} / 复算 ${expected.length}），前 ${limit} 字符相同`
  const from = Math.max(0, at - 24)
  const slice = (text) => JSON.stringify(text.slice(from, at + 24))
  return `第 ${at} 个字符起不同：种子 ${slice(actual)} / 复算 ${slice(expected)}`
}

/**
 * 修订迁移的**逐字段复核**（纯函数）：把产物文本与「冻结夹具 + 差量」派生的期望值对一遍。
 *
 * 覆盖四类真实故障，每条都写过负样本：
 * 1. 手改迁移内容 → 内容/摘要/字节数与复算不一致；
 * 2. 有人改了已上线的夹具 → `base_content` 与冻结原文不一致（基点是「夹具没被动过」的硬证据）；
 * 3. 幂等守卫被删 → 重复执行会覆盖业务改动 / 撞历史主键；
 * 4. 身份段撞车 → 修订历史 id 落进资产区间，直接撞主键。
 *
 * `options` 只为负样本自证存在（换 idBase / 换批次表造「身份段撞车」），生产调用一律省略：
 * 默认值就是本模块导出的真值，所以「不传」与「传真值」等价。
 *
 * @param {object} [options]
 * @param {bigint} [options.idBase] 修订历史 id 起点（默认 REVISION_ID_BASE）
 * @param {Array<object>} [options.seedBatches] 种子批次表（默认 SEED_BATCHES）
 * @param {Array<object>} [options.revisionBatches] 修订批次表（默认 REVISION_BATCHES）
 * @returns {string[]} 问题列表（空 = 通过）
 */
export function verifyRevisionText(text, quote, batch, fixtureById, options = {}) {
  const idBase = options.idBase ?? REVISION_ID_BASE
  const seedBatches = options.seedBatches ?? SEED_BATCHES
  const revisionBatches = options.revisionBatches ?? REVISION_BATCHES
  const problems = []
  const expected = revisionRows(batch, fixtureById, { idBase })
  const { rows, problems: parseProblems } = parseRevisionRows(text, quote)
  problems.push(...parseProblems)
  if (rows.length !== expected.length) {
    problems.push(`解析到 ${rows.length} 条修订，声明是 ${expected.length} 条`)
  }
  const seen = new Set()
  for (const row of rows) {
    const want = expected[row.ord]
    if (!want) {
      problems.push(`ord=${row.ord} 超出修订范围（${expected.length} 条）`)
      continue
    }
    if (seen.has(row.code)) problems.push(`修订里 code 重复：${row.code}`)
    seen.add(row.code)
    for (const field of ['code', 'name', 'digest', 'bytes', 'historyId']) {
      if (row[field] !== want[field]) {
        problems.push(`${row.code} 的 ${field} 不一致（迁移 ${row[field]} / 复算 ${want[field]}）`)
      }
    }
    if (row.content !== want.content) {
      problems.push(`${row.code} 的 content 与复算不一致：${describeContentDiff(row.content, want.content)}`)
    }
    // base_content 必须**逐字等于**冻结夹具原文：这是「基点没过期」的唯一硬证据。
    if (row.baseContent !== want.baseContent) {
      problems.push(
        `${row.code} 的 base_content 与冻结夹具不一致（夹具被改过，或修订基点过期）：` +
          describeContentDiff(row.baseContent, want.baseContent)
      )
    }
  }

  // 身份段：修订历史 id 必须与所有资产 / 历史 id 区间错开，否则直接撞主键。
  for (const seed of seedBatches) {
    if (batch.migration === seed.migration) problems.push(`与第 ${seed.id} 批共用迁移文件名`)
    const seedLast = seed.idBase + 2n * BigInt(999) + 1n
    if (idBase > seed.idBase && idBase <= seedLast) {
      problems.push(`修订历史 id 起点 ${idBase} 落在第 ${seed.id} 批的身份区间里`)
    }
  }
  for (const other of revisionBatches) {
    if (other.id === batch.id) continue
    if (other.migration === batch.migration) problems.push(`与修订批次 ${other.id} 共用迁移文件名`)
    if (other.tempTable === batch.tempTable) problems.push(`与修订批次 ${other.id} 共用临时表名`)
  }
  if (idBase % 2n !== 1n) problems.push(`修订历史 id 起点 ${idBase} 不是奇数（成对约定）`)

  // 幂等守卫：只改「种下后没人动过」的行。少了 base_content 比对就等于「无条件覆盖用户改动」。
  const guarded = /AND revision = 1/.test(text) && /base_content/.test(text) && /revision = revision \+ 1/.test(text)
  if (!guarded) problems.push('缺少「只改未改动过的行」的守卫（revision = 1 + base_content 比对）')
  const historyGuarded =
    /ON CONFLICT DO NOTHING/.test(text) || /WHERE NOT EXISTS \(\s*SELECT 1 FROM iot_scada_asset_change history/.test(text)
  if (!historyGuarded) problems.push('缺少「修订历史不重复写」的守卫')
  return problems
}

/** 按编号取批次；找不到就抛错，避免 `--batch 4` 静默什么都不做。 */
export function batchById(id) {
  const batch = SEED_BATCHES.find((entry) => entry.id === id)
  if (!batch) throw new Error(`没有第 ${id} 批种子（现有 ${SEED_BATCHES.map((entry) => entry.id).join('/')}）`)
  return batch
}

/**
 * 内容列只保留协议字段，重排成固定键序，保证输出字节稳定。
 *
 * 这里**不是**在重写图元：写入 DB 的 content 只保留图元协议认识的字段，
 * 未知字段一律丢弃，避免夹具里的临时标注（作者、备注）跟着进生产库。
 */
export function contentOf(symbol) {
  const content = {
    category: symbol.category,
    width: symbol.width,
    height: symbol.height
  }
  if (symbol.equipmentType) content.equipmentType = symbol.equipmentType
  content.parts = symbol.parts
  content.ports = symbol.ports
  content.signals = symbol.signals
  return JSON.stringify(content)
}

/** 历史摘要：内容原文 UTF-8 字节的 SHA-256 前 16 位（与既有种子约定一致）。 */
export function digestOf(text) {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex').slice(0, 16)
}

/**
 * 把夹具展开成种子行：身份、内容、摘要、字节数一次算全。
 * 夹具本身不合法（空、超上限、code 重复、缺中文名、含 SQL 敏感字符）时直接抛错——
 * 这些条件在生成期就该拦下，而不是等迁移执行到一半才炸。
 *
 * `idBase` 省略时按第一批的身份区间，兼容既有调用点。
 */
export function loadRows(symbols, idBase = ASSET_ID_BASE) {
  if (!Array.isArray(symbols) || symbols.length === 0) throw new Error('图元 fixture 为空')
  if (symbols.length > CATALOG_LIMIT) throw new Error(`图元数量 ${symbols.length} 超过图库上限 ${CATALOG_LIMIT}`)
  const seen = new Set()
  return symbols.map((symbol, index) => {
    if (seen.has(symbol.code)) throw new Error(`图元 code 重复：${symbol.code}`)
    seen.add(symbol.code)
    if (!symbol.name || !String(symbol.name).trim()) throw new Error(`图元缺少中文名：${symbol.code}`)
    for (const field of ['code', 'name']) {
      if (/['$;]/.test(symbol[field])) throw new Error(`图元 ${symbol.code} 的 ${field} 含 SQL 敏感字符`)
    }
    const content = contentOf(symbol)
    const bytes = Buffer.byteLength(content, 'utf8')
    return {
      ord: index,
      code: symbol.code,
      name: symbol.name,
      content,
      bytes,
      digest: digestOf(content),
      assetId: idBase + BigInt(index) * 2n,
      changeId: idBase + BigInt(index) * 2n + 1n
    }
  })
}
