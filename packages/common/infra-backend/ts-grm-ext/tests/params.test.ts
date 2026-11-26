import { describe, expect, test } from 'bun:test'
import { renderParams } from '../backend/params.ts'

describe('renderParams：命名参数 → 位置占位符', () => {
  test('PG：按出现顺序编号，同一个名字出现两次得到两个占位符', () => {
    const result = renderParams('SELECT 1 WHERE a = :x AND b = :x', { x: 1 }, 'numbered')
    expect(result.text).toBe('SELECT 1 WHERE a = $1 AND b = $2')
    expect(result.params).toEqual([1, 1])
  })

  test('sql.js：全部是 ?，参数按出现顺序追加', () => {
    const result = renderParams('SELECT 1 WHERE a = :x AND b = :y', { x: 1, y: 2 }, 'positional')
    expect(result.text).toBe('SELECT 1 WHERE a = ? AND b = ?')
    expect(result.params).toEqual([1, 2])
  })

  test(':...name 展开成一组占位符', () => {
    const result = renderParams('WHERE r.relation IN (:...kinds)', { kinds: ['A', 'B', 'C'] }, 'numbered')
    expect(result.text).toBe('WHERE r.relation IN ($1, $2, $3)')
    expect(result.params).toEqual(['A', 'B', 'C'])
  })

  test(':...name 是空数组时必须抛错（IN () 在两种方言上都不是合法 SQL）', () => {
    expect(() => renderParams('WHERE x IN (:...ids)', { ids: [] }, 'numbered')).toThrow('空数组')
  })

  test('::type 原样保留，不当作命名参数', () => {
    const result = renderParams('SELECT ?::jsonb', {}, 'numbered')
    expect(result.text).toBe('SELECT ?::jsonb')
  })

  test('字符串字面量里的冒号不动（时刻格式、时间文本）', () => {
    const result = renderParams(
      "SELECT * FROM t WHERE fmt = 'HH:mm:ss' AND a = :a",
      { a: 1 },
      'numbered',
    )
    expect(result.text).toBe("SELECT * FROM t WHERE fmt = 'HH:mm:ss' AND a = $1")
    expect(result.params).toEqual([1])
  })

  test('字符串字面量里的转义单引号不结束字面量', () => {
    const result = renderParams("SELECT 'it''s 12:30' , :a", { a: 1 }, 'positional')
    expect(result.text).toBe("SELECT 'it''s 12:30' , ?")
  })

  test('SQL 里出现、但调用方没给值的命名参数：响亮失败', () => {
    expect(() => renderParams('WHERE a = :missing', { other: 1 }, 'numbered')).toThrow(':missing')
  })
})
