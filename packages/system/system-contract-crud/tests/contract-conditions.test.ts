import { describe, expect, test } from 'bun:test'
import { conditionsOf } from '../backend/model/contract-conditions.ts'

/**
 * 查询参数名由客户端控制，普通对象不能作为收集器。
 *
 * `__proto__` / `constructor` / `toString` 都是 `Object.prototype` 上的键；
 * 若用 `{}` 收集，重复键分支会读到函数或对象，再调用 `.push()` 直接 500。
 * 这个文件不连库，固定的是 page / simple-list / export 共用的入口。
 */
describe('契约查询参数收集', () => {
  test('原型保留字作为参数名仍按普通重复键收集', () => {
    const conditions = conditionsOf(new URLSearchParams(
      '__proto__=a&__proto__=b&constructor=c&toString=d&name=e',
    ))
    expect(Object.getPrototypeOf(conditions)).toBeNull()
    expect(conditions['__proto__']).toEqual(['a', 'b'])
    expect(conditions['constructor']).toEqual(['c'])
    expect(conditions['toString']).toEqual(['d'])
    expect(conditions.name).toEqual(['e'])
  })
})
