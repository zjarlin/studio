import { describe, expect, test } from 'bun:test'
import { detectRenderer, extensionOf, formatTable } from '../shared/detect.ts'
import { PREVIEW_FORMATS, type Renderer } from '../shared/models.ts'

/**
 * 「文件名 → 渲染器」是与旧插件 `formats.rs::detect` 逐条对齐的判据。
 *
 * 这里钉住的是**边界**，不是「常见扩展名能用」：`.env`、`trailing.`、大小写、
 * 路径分隔符这四类在 JS 里各有一处容易写错的默认行为（`split('.')` 取最后一段、
 * `lastIndexOf > 0`、`toLowerCase()`、`/[\\/]/`）。
 */
describe('extensionOf', () => {
  test('普通扩展名转小写', () => {
    expect(extensionOf('report.PDF')).toBe('pdf')
    expect(extensionOf('robot.STL')).toBe('stl')
  })

  test('只看最后一段：路径里的点不算扩展名', () => {
    expect(extensionOf('a/b.c/readme.md')).toBe('md')
    expect(extensionOf('C:\\dir.v2\\drawing.DWG')).toBe('dwg')
  })

  test('点号结尾没有扩展名', () => {
    expect(extensionOf('trailing.')).toBe('')
  })

  test('.env 这类隐藏文件没有扩展名', () => {
    // 旧插件 `index <= 0` 的判据：`.env` 的最后一个点在第 0 位，不算扩展名。
    expect(extensionOf('.env')).toBe('')
    expect(extensionOf('/root/.bashrc')).toBe('')
    // `.env.local` 有小写扩展名 `local` —— 与旧插件同结论（`local` 不在表里 → download）。
    expect(extensionOf('.env.local')).toBe('local')
  })

  test('无扩展名', () => {
    expect(extensionOf('Makefile')).toBe('')
    expect(extensionOf('')).toBe('')
  })
})

describe('detectRenderer', () => {
  test('表内扩展名各归其渲染器', () => {
    expect(detectRenderer('a.png')).toBe('image')
    expect(detectRenderer('a.svg')).toBe('image')
    expect(detectRenderer('a.pdf')).toBe('pdf')
    expect(detectRenderer('a.docx')).toBe('docx')
    expect(detectRenderer('a.xlsx')).toBe('xlsx')
    expect(detectRenderer('a.dwg')).toBe('dwg')
    expect(detectRenderer('a.dxf')).toBe('dwg')
    expect(detectRenderer('a.step')).toBe('model')
    expect(detectRenderer('a.zip')).toBe('archive')
    expect(detectRenderer('a.md')).toBe('markdown')
  })

  test('csv 归文本而不是表格（表里 text 排在 xlsx 前面）', () => {
    // 顺序有意义：`detect` 取第一个命中的渲染器。改成「表格」会让 CSV 打开成
    // 一张没有样式的表，看起来像解析失败。
    expect(detectRenderer('data.csv')).toBe('text')
    expect(detectRenderer('data.tsv')).toBe('text')
  })

  test('未知 / 无扩展名 → download', () => {
    expect(detectRenderer('a.bin')).toBe('download')
    expect(detectRenderer('trailing.')).toBe('download')
    expect(detectRenderer('.env')).toBe('download')
    expect(detectRenderer('Makefile')).toBe('download')
  })

  test('大小写不敏感', () => {
    expect(detectRenderer('A.PDF')).toBe('pdf')
    expect(detectRenderer('Robot.STL')).toBe('model')
  })
})

describe('formatTable', () => {
  test('展开后的表覆盖 format 声明的每一个扩展名', () => {
    const table = formatTable()
    for (const format of PREVIEW_FORMATS) {
      for (const extension of format.extensions) {
        expect(table.get(extension)).toBe(format.renderer)
      }
    }
  })

  test('同一个扩展名只保留第一个声明它的渲染器（与 detect 同序）', () => {
    const table = formatTable()
    const duplicated = PREVIEW_FORMATS.flatMap((format) =>
      format.extensions.map((extension) => ({ extension, renderer: format.renderer })),
    )
    const first = new Map<string, Renderer>()
    for (const item of duplicated) if (!first.has(item.extension)) first.set(item.extension, item.renderer)
    for (const [extension, renderer] of first) expect(table.get(extension)).toBe(renderer)
  })
})
