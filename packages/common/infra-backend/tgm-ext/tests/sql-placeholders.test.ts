import { describe, expect, test } from 'bun:test'
import { bindSqlPlaceholders, rewriteSqlPlaceholders } from '../backend/sql-placeholders.ts'

describe('rawSql 占位符归一', () => {
  test('裸 ? 按出现顺序改写成 PG 的 $n；SQLite 保持 ?', () => {
    const sql = 'select * from t where a = ? and b = ?'
    expect(rewriteSqlPlaceholders(sql, 'numbered')).toBe('select * from t where a = $1 and b = $2')
    expect(rewriteSqlPlaceholders(sql, 'positional')).toBe(sql)
  })

  test('编号占位在 PG 上保留编号；SQLite 展开成位置占位', () => {
    const sql = 'select * from t where a = ?1 or b = ?1 or c = ?2'
    expect(rewriteSqlPlaceholders(sql, 'numbered')).toBe('select * from t where a = $1 or b = $1 or c = $2')
    expect(bindSqlPlaceholders(sql, ['x', 'y'], 'numbered')).toEqual({
      text: 'select * from t where a = $1 or b = $1 or c = $2',
      params: ['x', 'y'],
    })
    expect(bindSqlPlaceholders(sql, ['x', 'y'], 'positional')).toEqual({
      text: 'select * from t where a = ? or b = ? or c = ?',
      params: ['x', 'x', 'y'],
    })
    expect(bindSqlPlaceholders('select * from t where a = $1 or b = $1', ['x'], 'positional')).toEqual({
      text: 'select * from t where a = ? or b = ?',
      params: ['x', 'x'],
    })
  })

  test('字符串、标识符、注释与 dollar quote 里的 ? 不改写', () => {
    const sql = "select 'a?b' as \"c?d\" from t -- e?f\n/* g?h */ where x = ? and y = $$i?j$$"
    expect(rewriteSqlPlaceholders(sql, 'numbered'))
      .toBe("select 'a?b' as \"c?d\" from t -- e?f\n/* g?h */ where x = $1 and y = $$i?j$$")
  })

  test('JSONB 运算符 ?| / ?& / col ? key 不当作占位符', () => {
    expect(rewriteSqlPlaceholders("select * from t where data ?| array['a'] and data ? 'b' and id = ?", 'numbered'))
      .toBe("select * from t where data ?| array['a'] and data ? 'b' and id = $1")
  })

  test('裸 ? 与编号占位混用直接报错', () => {
    expect(() => rewriteSqlPlaceholders('select * from t where a = ? and b = ?1', 'numbered'))
      .toThrow('不能混用')
  })

  test('编号超出参数个数时响亮失败', () => {
    expect(() => bindSqlPlaceholders('select * from t where a = $2', ['only-one'], 'positional'))
      .toThrow('超出参数个数')
  })
})
