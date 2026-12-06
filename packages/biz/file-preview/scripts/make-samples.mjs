/**
 * 生成 `docs/formats.e2e.mjs` 用的五份样张（PDF / XLSX / ZIP / DXF / STL）。
 *
 * ## 为什么脚本生成而不是把二进制塞进仓库
 *
 * 这五个文件是**测试输入**，不是功能产物：它们的字节内容除了「能被对应解析器
 * 打开」以外没有任何语义。塞进仓库会让 diff 里出现不可读的二进制，也让
 * 「我要多测一种格式」变成「再拷一个文件进去」。这里用最小合法结构现造：
 *
 * - PDF 手写 xref（不引第三方 PDF 生成器）；
 * - XLSX 用仓里已有的 `xlsx`（与运行时同一个版本，写出来的就是它会读的形状）；
 * - ZIP 用 Node 自带 `zlib` 的 `zipfile` 语义（Python 那条路径），这里用 `fflate`；
 * - DXF 是一段纯文本（LINE + CIRCLE + TEXT，三个实体、三个图层）；
 * - STL 是二进制单三角面。
 *
 * 输出目录默认 `/tmp/fpsamples`，`SAMPLES_DIR` 可覆盖。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import * as XLSX from 'xlsx'

const out = resolve(process.env.SAMPLES_DIR || '/tmp/fpsamples')
mkdirSync(out, { recursive: true })

// ── PDF：一页、一行文字 ────────────────────────────────────────────────
function pdf(text) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  const stream = `BT /F1 24 Tf 20 100 Td (${text}) Tj ET`
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  let body = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((object, index) => {
    offsets.push(body.length)
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}

writeFileSync(resolve(out, 'sample.pdf'), pdf('Hello PDF'))

// ── XLSX：两张工作表、列宽、数字单元格 ────────────────────────────────
const workbook = XLSX.utils.book_new()
const sheet = XLSX.utils.aoa_to_sheet([
  ['名称', '数量', '单价'],
  ['泵 A', 3, 1200],
  ['泵 B', 5, 980.5],
])
sheet['!cols'] = [{ wpx: 120 }, { wpx: 80 }, { wpx: 100 }]
XLSX.utils.book_append_sheet(workbook, sheet, '清单')
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['第二张表'], [42]]), '附加')
writeFileSync(
  resolve(out, 'sample.xlsx'),
  XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }),
)

// ── ZIP：目录项 + 两个文件 ─────────────────────────────────────────────
writeFileSync(
  resolve(out, 'sample.zip'),
  zipSync({
    'a/readme.txt': strToU8('hello zip'),
    'b/data.json': strToU8('{"a":1}'),
    'dir/': new Uint8Array(0),
  }),
)

// ── DXF：LINE + CIRCLE + TEXT，三个图层 ───────────────────────────────
writeFileSync(
  resolve(out, 'sample.dxf'),
  [
    '0', 'SECTION', '2', 'HEADER', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'LINE', '8', '0', '10', '0.0', '20', '0.0', '11', '100.0', '21', '100.0',
    '0', 'CIRCLE', '8', 'walls', '10', '50.0', '20', '50.0', '40', '25.0',
    '0', 'TEXT', '8', 'notes', '10', '10.0', '20', '10.0', '40', '5.0', '1', 'Hello CAD',
    '0', 'ENDSEC', '0', 'EOF', '',
  ].join('\n'),
)

// ── STL：一个三角面（二进制） ─────────────────────────────────────────
const stl = Buffer.alloc(84 + 50)
stl.writeUInt32LE(1, 80)
const values = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0]
values.forEach((value, index) => stl.writeFloatLE(value, 84 + index * 4))
stl.writeUInt16LE(0, 84 + 48)
writeFileSync(resolve(out, 'sample.stl'), stl)

console.log(`样本已生成：${out}`)
