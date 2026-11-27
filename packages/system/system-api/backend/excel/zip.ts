/**
 * 最小 ZIP 读写（`.xlsx` 的容器层）。
 *
 * ## 为什么不用 `node:zlib` 的便利封装或第三方 zip 库
 *
 * 读侧与写侧的需求完全不同，但都极窄：
 *
 * | 方向 | 需要的 | 不需要的 |
 * | --- | --- | --- |
 * | 写 | store / deflate、单文件 ≤ 几百 KB、无 ZIP64 | 加密、分卷、注释、属性 |
 * | 读 | 中央目录 + deflate / store | 同上 |
 *
 * 一个通用 zip 库会把上面「不需要」的列全都塞进依赖树，而本仓的约束是
 * **不新增 npm 依赖**（`studio/pnpm-lock.yaml` 与 `backend-ts/bun.lock` 都有并行
 * 改动未提交，本轮禁止动锁文件）。所以容器层自己写：ZIP 的本地头 + 中央目录 +
 * 尾记录一共三个结构，字段全是小端，二百行写得完。
 *
 * 压缩用 `node:zlib` 的 `deflateRawSync` / `inflateRawSync`：这两个是**运行时自带**的
 * 能力（Bun 与 Node 同形），不是依赖。
 *
 * ## 保真点：stored 与 deflate 都要会读
 *
 * 我们自己写出来的 xlsx 一律 deflate（体积小一个量级）；但用户上传的 .xlsx
 * 可能是任何工具产出的，Excel 自己会混用 store（小文件）与 deflate。
 * 只支持其中一种的结果是「某些用户上传的文件报 `Excel 文件解析失败`」。
 */
import { deflateRawSync, inflateRawSync } from 'node:zlib'

import {
  concat,
  decodeLatin1,
  indexOfBytes,
  readU16,
  readU32,
  u16,
  u32,
  utf8,
  viewOf,
} from './bytes.ts'

/** ZIP 里的一个文件。`name` 是容器内路径（正斜杠）。 */
export interface ZipEntry {
  readonly name: string
  readonly data: Uint8Array
}

const LOCAL_SIGNATURE = 0x04034b50
const CENTRAL_SIGNATURE = 0x02014b50
const END_SIGNATURE = 0x06054b50

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

/** 标准 CRC-32（ZIP 的校验列）。 */
export function crc32(source: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of source) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * 写一个 ZIP。
 *
 * `deflate = false` 时全部 store —— 只在「压缩反而更大」的极小文件上更优，
 * 这里留这个开关是为了用例能构造**两种压缩方式**的输入去喂读侧。
 */
export function writeZip(entries: readonly ZipEntry[], options: { deflate?: boolean } = {}): Uint8Array {
  const deflate = options.deflate ?? true
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const nameBytes = utf8(entry.name)
    // 压缩后没有变小时改为 store：Excel 自己也这么做，读侧两种都认。
    const compressed = deflate ? new Uint8Array(deflateRawSync(entry.data, { level: 9 })) : entry.data
    const useDeflate = deflate && compressed.length < entry.data.length
    const body = useDeflate ? compressed : entry.data
    const method = useDeflate ? 8 : 0
    const crc = crc32(entry.data)

    const local = concat([
      u32(LOCAL_SIGNATURE),
      // 版本 20（2.0）、通用位 0x0800（文件名按 UTF-8）—— 没有这个位，
      // 中文文件名会被解成本地代码页。
      u16(20),
      u16(0x0800),
      u16(method),
      u16(0),          // 时间
      u16(0x21),       // 日期（1980-01-01，固定的：同一输入必须同一字节）
      u32(crc),
      u32(body.length),
      u32(entry.data.length),
      u16(nameBytes.length),
      u16(0),          // extra 长度
      nameBytes,
      body,
    ])
    const central = concat([
      u32(CENTRAL_SIGNATURE),
      u16(20),         // 生成版本
      u16(20),         // 需要版本
      u16(0x0800),
      u16(method),
      u16(0),
      u16(0x21),
      u32(crc),
      u32(body.length),
      u32(entry.data.length),
      u16(nameBytes.length),
      u16(0),          // extra
      u16(0),          // comment
      u16(0),          // 起始磁盘
      u16(0),          // 内部属性
      u32(0),          // 外部属性
      u32(offset),
      nameBytes,
    ])
    locals.push(local)
    centrals.push(central)
    offset += local.length
  }
  const centralBytes = concat(centrals)
  const end = concat([
    u32(END_SIGNATURE),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralBytes.length),
    u32(offset),
    u16(0),
  ])
  return concat([...locals, centralBytes, end])
}

/** 读一个 ZIP：只有名字与解压后的字节，不解释内容。 */
export function readZip(source: Uint8Array): readonly ZipEntry[] {
  const view = viewOf(source)
  // 尾记录从后往前找：注释长度不定，但通常为 0，从末尾 64KB 内找足够。
  const endOffset = findEndSignature(source)
  if (endOffset < 0) {
    throw new Error('不是合法的 ZIP 文件（找不到中央目录尾）')
  }
  const count = readU16(view, endOffset + 10)
  const centralSize = readU32(view, endOffset + 12)
  const centralOffset = readU32(view, endOffset + 16)
  if (centralOffset + centralSize > source.length) {
    throw new Error('ZIP 中央目录越界')
  }
  const entries: ZipEntry[] = []
  let cursor = centralOffset
  for (let index = 0; index < count; index += 1) {
    if (readU32(view, cursor) !== CENTRAL_SIGNATURE) {
      throw new Error('ZIP 中央目录项签名不对')
    }
    const method = readU16(view, cursor + 10)
    const compressedSize = readU32(view, cursor + 20)
    const uncompressedSize = readU32(view, cursor + 24)
    const nameLength = readU16(view, cursor + 28)
    const extraLength = readU16(view, cursor + 30)
    const commentLength = readU16(view, cursor + 32)
    const localOffset = readU32(view, cursor + 42)
    const name = decodeLatin1(source.subarray(cursor + 46, cursor + 46 + nameLength))
    entries.push({
      name,
      data: readEntryData(view, source, localOffset, method, compressedSize, uncompressedSize),
    })
    cursor += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/** 读一个文件的正文：定位本地头 → 跳过本地文件名与 extra → 取 `compressedSize` 字节。 */
function readEntryData(
  view: DataView,
  source: Uint8Array,
  localOffset: number,
  method: number,
  compressedSize: number,
  uncompressedSize: number,
): Uint8Array {
  if (readU32(view, localOffset) !== LOCAL_SIGNATURE) {
    throw new Error('ZIP 本地头签名不对')
  }
  // 本地头的名字/extra 长度与中央目录**可能不同**（规范允许），所以必须读本地这一份。
  const nameLength = readU16(view, localOffset + 26)
  const extraLength = readU16(view, localOffset + 28)
  const start = localOffset + 30 + nameLength + extraLength
  const body = source.subarray(start, start + compressedSize)
  if (method === 0) {
    return body
  }
  if (method === 8) {
    const inflated = new Uint8Array(inflateRawSync(body))
    if (inflated.length !== uncompressedSize) {
      throw new Error('ZIP 解压长度与声明不符')
    }
    return inflated
  }
  throw new Error(`ZIP 压缩方式不支持：${method}`)
}

/** 从尾部往前找中央目录尾签名。 */
function findEndSignature(source: Uint8Array): number {
  const view = viewOf(source)
  const from = Math.max(0, source.length - 66_000)
  for (let offset = source.length - 22; offset >= from; offset -= 1) {
    if (readU32(view, offset) === END_SIGNATURE) {
      return offset
    }
  }
  return indexOfBytes(source, new Uint8Array([0x50, 0x4b, 0x05, 0x06]))
}

/** 容器里找一份文件（名字精确匹配；没有回 `undefined`）。 */
export function zipEntryOf(entries: readonly ZipEntry[], name: string): ZipEntry | undefined {
  return entries.find((entry) => entry.name === name)
}
