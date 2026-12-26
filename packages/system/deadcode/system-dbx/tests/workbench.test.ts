import { describe, expect, test } from 'bun:test'
import {
  cellTextOf,
  duplicateColumnsOf,
  limitInputOf,
  pruneHistory,
  quoteIdentifierSafely,
  shouldSubmit,
} from '../shared/workbench.ts'

/**
 * 页面纯函数的边界。这里钉的每一条都对应一个**看得见的错**：
 * 单元格 `null` 显示成 "null"、重名列不提示、限行输错静默用默认值、
 * 快捷键只认一半、表名里的引号把 SQL 拼坏。
 */

describe('单元格文本', () => {
  test('null 给空串（由页面单独画 NULL），布尔给 true/false 而不是 1/0', () => {
    expect(cellTextOf(null)).toBe('')
    expect(cellTextOf(true)).toBe('true')
    expect(cellTextOf(false)).toBe('false')
    expect(cellTextOf(0)).toBe('0')
    expect(cellTextOf('')).toBe('')
  })
})

describe('重名列', () => {
  test('重名的报一次，顺序按首次出现', () => {
    expect(duplicateColumnsOf(['a', 'a', 'b', 'a'])).toEqual(['a'])
    expect(duplicateColumnsOf(['id', 'name', 'id'])).toEqual(['id'])
    expect(duplicateColumnsOf(['a', 'b'])).toEqual([])
    expect(duplicateColumnsOf([])).toEqual([])
  })
})

describe('标识符引用', () => {
  test('无条件加引号，内嵌引号翻倍（两种方言通用）', () => {
    expect(quoteIdentifierSafely('user')).toBe('"user"')
    expect(quoteIdentifierSafely('order')).toBe('"order"')
    expect(quoteIdentifierSafely('a"b')).toBe('"a""b"')
    // 非 ASCII 也必须加引号：`tgm-ext` 那条只给关键字加引号，中文表名会裸着拼进去。
    expect(quoteIdentifierSafely('设备台账')).toBe('"设备台账"')
    expect(quoteIdentifierSafely('a b')).toBe('"a b"')
  })

  test('分号与注释不会跑出引号外（拼接后仍是一个标识符）', () => {
    // 这不是「转义了分号」，而是「分号在引号里就是普通字符」——
    // 反证：不加引号的 `x; drop table t` 会变成两条语句。
    expect(quoteIdentifierSafely('x; drop table t')).toBe('"x; drop table t"')
  })
})

describe('行数上限输入', () => {
  const bounds = { defaultLimit: 200, maxLimit: 5000 }

  test('空串 = 用服务端默认值（不是 0 行）', () => {
    expect(limitInputOf('', bounds)).toEqual({ limit: undefined, valid: true, clamped: false })
    expect(limitInputOf('   ', bounds)).toEqual({ limit: undefined, valid: true, clamped: false })
  })

  test('写错不静默改成默认值：报 invalid 让页面提示', () => {
    // 静默用默认值的后果：用户以为限了 100 行，实际取了 5000 行。
    expect(limitInputOf('abc', bounds).valid).toBe(false)
    expect(limitInputOf('0', bounds).valid).toBe(false)
    expect(limitInputOf('-5', bounds).valid).toBe(false)
    expect(limitInputOf('Infinity', bounds).valid).toBe(false)
  })

  test('超过上界夹到上界，并告诉页面「被夹过」', () => {
    expect(limitInputOf('999999', bounds)).toEqual({ limit: 5000, valid: true, clamped: true })
    expect(limitInputOf('5000', bounds)).toEqual({ limit: 5000, valid: true, clamped: false })
    expect(limitInputOf('12.7', bounds)).toEqual({ limit: 12, valid: true, clamped: false })
  })
})

describe('快捷键', () => {
  test('Ctrl+Enter 与 Cmd+Enter 都执行；回车与其它修饰都不执行', () => {
    expect(shouldSubmit({ key: 'Enter', ctrlKey: true, metaKey: false })).toBe(true)
    expect(shouldSubmit({ key: 'Enter', ctrlKey: false, metaKey: true })).toBe(true)
    expect(shouldSubmit({ key: 'Enter', ctrlKey: false, metaKey: false })).toBe(false)
    expect(shouldSubmit({ key: 'a', ctrlKey: true, metaKey: false })).toBe(false)
  })
})

describe('历史裁剪', () => {
  test('按原文去重只留最近一次，再截到上限', () => {
    const entries = [
      { sql: 'select 3', at: 3 },
      { sql: 'select 1', at: 1 },
      { sql: 'select 3', at: 2 },
    ]
    expect(pruneHistory(entries, 10)).toEqual([
      { sql: 'select 3', at: 3 },
      { sql: 'select 1', at: 1 },
    ])
    expect(pruneHistory(entries, 1)).toHaveLength(1)
    expect(pruneHistory([], 10)).toEqual([])
  })
})
