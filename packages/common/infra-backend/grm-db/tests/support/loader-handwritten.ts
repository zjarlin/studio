import { model, prop, ScalarProvider, ScalarType } from '@ts-grm/core'
import { z } from 'zod'

/**
 * 手写那一半：与 `loader-models.ts` 的元数据**逐字等价**的 `model()` 写法。
 *
 * 它就是 `describeSpecAsCode()` 输出的手抄版（含 `ScalarProvider` 那一段），
 * 用来当对拍的基准 —— 元数据那一支若哪天走了 `prop.bool().nullable()`，
 * 这里的 DDL 不会变，用例会红。
 */
export const LoaderBookHandwritten = model('LoaderBookHandwritten', 'id', class {
  id: unknown = prop.i64().asString()
  name: unknown = prop.str(50)
  edition: unknown = prop.i32()
  price: unknown = prop.num(10, 2)
  onSale: unknown = prop.scalar(ScalarProvider.of({
    valueType: z.boolean(),
    sqlType: ScalarType.BOOL,
    toValue: (value: unknown): boolean =>
      value === true || value === 1 || value === '1' || value === 't',
    toSql: (value: boolean): boolean => value,
  })).nullable()
}, (ctx) => {
  ctx.table('loader_book')
})
