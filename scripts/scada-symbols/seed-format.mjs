// 工业图元种子的「格式约定」：生成器与校验脚本共用同一份实现。
//
// 拆出来是因为 `--check` 只能证明「产物与生成器一致」，证明不了「产物里的内容真的等于夹具」。
// 校验脚本必须能独立复算 content / digest / id，否则生成器写错了两边一起错，检查照样全绿。
import { createHash } from 'node:crypto'

/** 资产 id 与历史 id 成对分配（历史 = 资产 + 1），改前缀等于改身份。 */
export const ASSET_ID_BASE = 681511170000000001n
/** SQLite 单条 INSERT 的行数上限：SQLITE_MAX_COMPOUND_SELECT 默认 500，这里留足余量。 */
export const SQLITE_ROWS_PER_INSERT = 50
/** 图库上限（后端 ScadaAssetStore 同步校验）：种子超过它说明该改上限而不是静默截断。 */
export const CATALOG_LIMIT = 1000

export const MIGRATION_NAME = 'V20261117_010000__seed_industrial_symbols.sql'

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
 */
export function loadRows(symbols) {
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
      assetId: ASSET_ID_BASE + BigInt(index) * 2n,
      changeId: ASSET_ID_BASE + BigInt(index) * 2n + 1n
    }
  })
}
