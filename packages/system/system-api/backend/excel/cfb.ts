/**
 * OLE2 / CFB（`.xls` 的外壳）读写。
 *
 * `.xls` 是 BIFF8 记录流，但**文件本身**是复合文档（Compound File Binary）：
 * 一个扇区化的容器，里面有 `Root Entry` 与若干命名流，Excel 只认名字是
 * `Workbook`（BIFF8）或 `Book`（BIFF5）的那个流。
 *
 * ## 为什么只写「一个流」的文档
 *
 * POI 的 `HSSFWorkbook` 产出的是 `Root Entry` + `Workbook`（+ 一堆空目录项）。
 * 平台侧不需要图片、不需要嵌入对象，所以写入器只支持「一个命名流」。
 * 这不是简化到不能用：Excel / LibreOffice / `xlrd` / POI 读的全部信息都在那个流里。
 *
 * ## 两条 xlwt 教出来的硬约束
 *
 * 1. **流要按 4096 对齐**：CFB 的 mini-stream 阈值就是 4096，流小于它会被要求放进
 *    MiniFAT + MiniStream（另一套扇区链）。把流补齐到 4096 的整数倍，它就永远走
 *    常规扇区 —— 少写两套结构与一条分支。
 * 2. **扇区分配顺序**：`header`（含前 109 个 SAT 扇区号）→ 流扇区 → SAT 扇区 →
 *    DIFAT 扇区 → 目录扇区。`xlrd` / POI 会按 `header.difat` 去找 SAT，顺序错了它
 *    读到的是流里的字节。
 * 3. **SAT 超过 109 个扇区就必须写 DIFAT 扩展**：头里只有 109 个位置，一个 SAT 扇区
 *    指 128 个扇区，于是流一旦超过 `109 × 128 × 512 ≈ 7 MB`，多出来的 SAT 扇区号
 *    只能放在 DIFAT 扇区里。漏写这一段的症状是**文件本身是坏的**，而按声明长度
 *    自己扫记录的读侧毫无察觉：POI 抛
 *    `IndexOutOfBoundsException: Index 521 out of bounds for length 109`
 *    （实测 `export-access-log` 34 MB / 522 个 SAT 扇区）。
 *
 * ## 与 `writeZip` 的分工
 *
 * 两个容器彼此独立：`.xlsx` 走 ZIP，`.xls` 走 CFB。它们的**唯一**共同点是
 * 「编解码由谁做」—— 那是 `sheet.ts` / `biff.ts` 的事。
 */
import {
  concat,
  decodeUtf16le,
  readU32,
  u16,
  u32,
  utf16le,
  viewOf,
} from './bytes.ts'

/** CFB 里一个流。 */
export interface CfbStream {
  readonly name: string
  readonly data: Uint8Array
}

const SECTOR = 512
const MINI_SECTOR = 64
const MINI_CUTOFF = 4096
const END_OF_CHAIN = 0xfffffffe
const FREE_SECTOR = 0xffffffff
const FAT_SECTOR = 0xfffffffd
const DIFAT_SECTOR = 0xfffffffc
const NO_STREAM = 0xffffffff
/** 头里直接放的下 SAT 扇区号个数（MS-CFB 2.2：`header.difat` 的前 109 项）。 */
const HEADER_DIFAT_ENTRIES = 109
/** 一个 DIFAT 扇区里放 SAT 扇区号的个数（最后一项是下一个 DIFAT 扇区号）。 */
const DIFAT_ENTRIES_PER_SECTOR = SECTOR / 4 - 1

/** 目录项类型（MS-CFB 2.6.1）。 */
const TYPE_STORAGE = 1
const TYPE_STREAM = 2
const TYPE_ROOT = 5

/** 一个目录项。 */
interface DirEntry {
  readonly name: string
  readonly type: number
  readonly start: number
  readonly size: number
  readonly child: number
}

/** 写一个只有一个命名流的复合文档。 */
export function writeCfb(streams: readonly CfbStream[]): Uint8Array {
  if (streams.length === 0) {
    throw new Error('CFB 至少要有一个流')
  }
  // 每个流都补齐到 4096 的整数倍，避开 MiniFAT（见文件头第 1 条）。
  //
  // ⚠️ 目录项里的 `size` 必须写**补齐后**的长度，不是原始长度：读侧（`xlrd` /
  // POI）按「目录项 size < 4096」判定「这个流在 mini stream 里」。写原始长度
  // 而实际放在常规扇区，读侧会去 MiniFAT 里找 —— 症状是
  // `OLE2 stream 'Workbook (from SSCS)': sector allocation table invalid entry`。
  const padded = streams.map((stream) => {
    const pad = (MINI_CUTOFF - (stream.data.length % MINI_CUTOFF)) % MINI_CUTOFF
    const body = concat([stream.data, new Uint8Array(pad)])
    return { name: stream.name, size: body.length, body }
  })

  // 扇区编号从 0 开始，先流、再 SAT、再目录（见文件头第 2 条）。
  const streamLayout: { start: number; count: number }[] = []
  let sector = 0
  for (const item of padded) {
    const count = item.body.length / SECTOR
    streamLayout.push({ start: sector, count })
    sector += count
  }
  const streamSectors = sector

  // SAT 需要多少扇区：一个 SAT 扇区能指 128 个扇区；SAT 自身、DIFAT 扇区与目录也要占。
  //
  // 三项互相依赖（SAT 要能指到 DIFAT、DIFAT 要能指到 SAT），所以迭代到不动点；
  // 每轮都只会让 satCount / difatCount 变大，必然收敛。
  let satCount = 0
  let difatCount = 0
  for (;;) {
    const neededDifat = satCount <= HEADER_DIFAT_ENTRIES
      ? 0
      : Math.ceil((satCount - HEADER_DIFAT_ENTRIES) / DIFAT_ENTRIES_PER_SECTOR)
    const total = streamSectors + satCount + neededDifat + 1 // +1 = 目录扇区
    const neededSat = Math.ceil(total / 128)
    if (neededSat === satCount && neededDifat === difatCount) {
      break
    }
    satCount = neededSat
    difatCount = neededDifat
  }
  const satStart = sector
  sector += satCount
  const difatStart = difatCount === 0 ? END_OF_CHAIN : sector
  sector += difatCount
  const dirStart = sector
  const dirCount = 1
  sector += dirCount
  const totalSectors = sector

  // 分配表
  const fat = new Uint32Array(satCount * 128).fill(FREE_SECTOR)
  streamLayout.forEach((layout) => {
    for (let index = 0; index < layout.count; index += 1) {
      fat[layout.start + index] = index === layout.count - 1 ? END_OF_CHAIN : layout.start + index + 1
    }
  })
  for (let index = 0; index < satCount; index += 1) {
    fat[satStart + index] = FAT_SECTOR
  }
  for (let index = 0; index < difatCount; index += 1) {
    fat[difatStart + index] = DIFAT_SECTOR
  }
  fat[dirStart] = END_OF_CHAIN

  // 目录：root(child=1) + 流 + 空项补到整扇区
  const entries: Uint8Array[] = [
    dirEntryOf({ name: 'Root Entry', type: TYPE_ROOT, start: END_OF_CHAIN, size: 0, child: 1 }),
    ...padded.map((item, index) =>
      dirEntryOf({
        name: item.name,
        type: TYPE_STREAM,
        start: streamLayout[index]?.start ?? 0,
        size: item.size,
        child: NO_STREAM,
      }),
    ),
  ]
  const emptyEntry = new Uint8Array(128)
  new DataView(emptyEntry.buffer).setUint32(68, NO_STREAM, true)
  new DataView(emptyEntry.buffer).setUint32(72, NO_STREAM, true)
  new DataView(emptyEntry.buffer).setUint32(76, NO_STREAM, true)
  new DataView(emptyEntry.buffer).setUint32(116, END_OF_CHAIN, true)
  while (entries.length % (SECTOR / 128) !== 0) {
    entries.push(emptyEntry)
  }
  const dirBytes = concat(entries)

  // 头部（512 字节）
  const header = new Uint8Array(SECTOR)
  const headerView = new DataView(header.buffer)
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0)
  headerView.setUint16(0x18, 0x003e, true)   // 修订号
  headerView.setUint16(0x1a, 0x0003, true)   // 版本 3（512 字节扇区）
  headerView.setUint16(0x1c, 0xfffe, true)   // 字节序标记（`xlrd` 就查这两个字节）
  headerView.setUint16(0x1e, 9, true)        // 扇区大小 2^9
  headerView.setUint16(0x20, 6, true)        // mini 扇区大小 2^6
  headerView.setUint32(0x2c, satCount, true)
  headerView.setUint32(0x30, dirStart, true)
  headerView.setUint32(0x38, MINI_CUTOFF, true)
  headerView.setUint32(0x3c, END_OF_CHAIN, true)  // 没有 MiniFAT
  headerView.setUint32(0x40, 0, true)
  headerView.setUint32(0x44, difatCount === 0 ? END_OF_CHAIN : difatStart, true)
  headerView.setUint32(0x48, difatCount, true)
  // 前 109 个 SAT 扇区号，其余填 FREE。SAT 多于 109 个扇区时，多出来的那部分写在
  // DIFAT 扇区里（见下面的 `difatBytes`）。
  for (let index = 0; index < HEADER_DIFAT_ENTRIES; index += 1) {
    const satSector = index < satCount && index < HEADER_DIFAT_ENTRIES ? satStart + index : FREE_SECTOR
    headerView.setUint32(0x4c + index * 4, satSector, true)
  }

  const fatBytes = new Uint8Array(fat.length * 4)
  const fatView = new DataView(fatBytes.buffer)
  fat.forEach((value, index) => fatView.setUint32(index * 4, value, true))

  // DIFAT 扩展：每个扇区 127 个 SAT 扇区号 + 指向下一个 DIFAT 扇区的指针。
  const difatBytes = new Uint8Array(difatCount * SECTOR)
  for (let block = 0; block < difatCount; block += 1) {
    const blockView = new DataView(difatBytes.buffer, block * SECTOR, SECTOR)
    for (let slot = 0; slot < DIFAT_ENTRIES_PER_SECTOR; slot += 1) {
      const satIndex = HEADER_DIFAT_ENTRIES + block * DIFAT_ENTRIES_PER_SECTOR + slot
      blockView.setUint32(
        slot * 4,
        satIndex < satCount ? satStart + satIndex : FREE_SECTOR,
        true,
      )
    }
    const next = block + 1 < difatCount ? difatStart + block + 1 : END_OF_CHAIN
    blockView.setUint32(DIFAT_ENTRIES_PER_SECTOR * 4, next, true)
  }

  const out = new Uint8Array(SECTOR + totalSectors * SECTOR)
  out.set(header, 0)
  let cursor = SECTOR
  for (const item of padded) {
    out.set(item.body, cursor)
    cursor += item.body.length
  }
  out.set(fatBytes, cursor)
  cursor += fatBytes.length
  out.set(difatBytes, cursor)
  cursor += difatBytes.length
  out.set(dirBytes, cursor)
  return out
}

/** 一个 128 字节的目录项。 */
function dirEntryOf(entry: DirEntry): Uint8Array {
  const out = new Uint8Array(128)
  const view = new DataView(out.buffer)
  const name = entry.name
  if (name.length > 31) {
    throw new Error(`CFB 目录项名字过长：${name}`)
  }
  out.set(utf16le(name), 0)
  view.setUint16(64, (name.length + 1) * 2, true)
  out[66] = entry.type
  out[67] = 1 // black（红黑树只有一个节点时就是黑）
  view.setUint32(68, NO_STREAM, true)  // left sibling
  view.setUint32(72, NO_STREAM, true)  // right sibling
  view.setUint32(76, entry.child, true)
  view.setUint32(116, entry.start, true)
  view.setUint32(120, entry.size, true)
  return out
}

/**
 * 读一个复合文档里的**所有**流。
 *
 * 只实现读 `.xls` 需要的那部分：常规扇区链 + MiniFAT / MiniStream。
 * 两条链都要，因为**别人产出的** `.xls`（Excel 自己、老版本 POI、`xlwt` 的某些配置）
 * 会把小于 4096 的记录流塞进 mini stream —— 只认常规扇区的结果是
 * 「我们自己写的能读、用户上传的读不了」。
 */
export function readCfb(source: Uint8Array): readonly CfbStream[] {
  const view = viewOf(source)
  if (view.byteLength < SECTOR) {
    throw new Error('不是合法的 OLE2 复合文档（长度不足）')
  }
  const signature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
  if (!signature.every((byte, index) => source[index] === byte)) {
    throw new Error('不是合法的 OLE2 复合文档（魔术字节不对）')
  }
  const sectorSize = 1 << readU16At(view, 0x1e)
  const miniSectorSize = 1 << readU16At(view, 0x20)
  const fatCount = readU32(view, 0x2c)
  const dirStart = readU32(view, 0x30)
  const miniCutoff = readU32(view, 0x38)
  const miniFatStart = readU32(view, 0x3c)
  const miniFatCount = readU32(view, 0x40)
  const difatStart = readU32(view, 0x44)
  const difatCount = readU32(view, 0x48)

  const sectorAt = (index: number): Uint8Array =>
    source.subarray(sectorSize + index * sectorSize, sectorSize + (index + 1) * sectorSize)

  // DIFAT：前 109 个在头里，其余在 DIFAT 扇区链上
  const fatSectors: number[] = []
  for (let index = 0; index < 109 && fatSectors.length < fatCount; index += 1) {
    const value = readU32(view, 0x4c + index * 4)
    if (value !== FREE_SECTOR && value !== END_OF_CHAIN) {
      fatSectors.push(value)
    }
  }
  let difat = difatStart
  for (let step = 0; step < difatCount && difat !== END_OF_CHAIN && difat !== FREE_SECTOR; step += 1) {
    const sector = sectorAt(difat)
    const sectorView = viewOf(sector)
    const perSector = sectorSize / 4
    for (let index = 0; index < perSector - 1; index += 1) {
      const value = readU32(sectorView, index * 4)
      if (value !== FREE_SECTOR && value !== END_OF_CHAIN) {
        fatSectors.push(value)
      }
    }
    difat = readU32(sectorView, (perSector - 1) * 4)
  }
  const fat: number[] = []
  for (const index of fatSectors) {
    const sector = sectorAt(index)
    const sectorView = viewOf(sector)
    for (let offset = 0; offset + 4 <= sectorSize; offset += 4) {
      fat.push(readU32(sectorView, offset))
    }
  }
  const chainOf = (start: number): readonly number[] => {
    const chain: number[] = []
    let current = start
    // 防环：链长不会超过扇区总数。
    const limit = source.length / sectorSize + 1
    while (current !== END_OF_CHAIN && current !== FREE_SECTOR && chain.length < limit) {
      chain.push(current)
      current = fat[current] ?? END_OF_CHAIN
    }
    return chain
  }
  const readChain = (start: number, size?: number): Uint8Array => {
    const parts = chainOf(start).map(sectorAt)
    const joined = concat(parts)
    return size === undefined ? joined : joined.subarray(0, size)
  }

  // MiniFAT 与 MiniStream
  const miniFat: number[] = []
  if (miniFatCount > 0 && miniFatStart !== END_OF_CHAIN && miniFatStart !== FREE_SECTOR) {
    const bytes = readChain(miniFatStart)
    const miniView = viewOf(bytes)
    for (let offset = 0; offset + 4 <= bytes.length; offset += 4) {
      miniFat.push(readU32(miniView, offset))
    }
  }

  const dirBytes = readChain(dirStart)
  const entries: { name: string; type: number; start: number; size: number }[] = []
  for (let offset = 0; offset + 128 <= dirBytes.length; offset += 128) {
    const entry = dirBytes.subarray(offset, offset + 128)
    const entryView = viewOf(entry)
    const nameLength = readU16At(entryView, 64)
    const name = nameLength > 2 ? decodeUtf16le(entry.subarray(0, nameLength - 2)) : ''
    entries.push({
      name,
      type: entry[66] ?? 0,
      start: readU32(entryView, 116),
      size: readU32(entryView, 120),
    })
  }
  const root = entries[0]
  if (root === undefined) {
    throw new Error('OLE2 复合文档没有根入口')
  }
  const ministream = root.start === END_OF_CHAIN || root.start === FREE_SECTOR
    ? new Uint8Array(0)
    : readChain(root.start)

  const readMini = (start: number, size: number): Uint8Array => {
    const parts: Uint8Array[] = []
    let current = start
    const limit = ministream.length / miniSectorSize + 1
    let guard = 0
    while (current !== END_OF_CHAIN && current !== FREE_SECTOR && guard < limit) {
      parts.push(ministream.subarray(current * miniSectorSize, (current + 1) * miniSectorSize))
      current = miniFat[current] ?? END_OF_CHAIN
      guard += 1
    }
    return concat(parts).subarray(0, size)
  }

  return entries
    .filter((entry) => entry.type === TYPE_STREAM)
    .map((entry) => ({
      name: entry.name,
      data: entry.size < miniCutoff ? readMini(entry.start, entry.size) : readChain(entry.start, entry.size),
    }))
}

/** `DataView` 读 16 位（避免把 `bytes.ts` 的越界保护带进 CFB 的偏移计算）。 */
function readU16At(view: DataView, offset: number): number {
  return view.getUint16(offset, true)
}

/** 从流集合里取 `Workbook`，退而求其次取 `Book`（BIFF5 的名字）。 */
export function workbookStreamOf(streams: readonly CfbStream[]): Uint8Array | undefined {
  const workbook = streams.find((stream) => stream.name === 'Workbook')
  if (workbook !== undefined) {
    return workbook.data
  }
  return streams.find((stream) => stream.name === 'Book')?.data
}
