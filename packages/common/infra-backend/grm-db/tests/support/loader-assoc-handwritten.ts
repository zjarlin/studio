import { model, prop } from '@ts-grm/core'

/**
 * 「元数据 == 手写模型」对拍里**关联**那一半的手写基准。
 *
 * 与 `loader-assoc-models.ts` 的元数据等价 —— 后者是这里的机器翻译版本。
 * 刻意保留用户原始示例的形状：`BookStore.books = prop.o2m(Book).mappedBy('store')`，
 * 而 `Book.store` 反过来是多对一。
 *
 * 两个要点：
 *
 * 1. **前向引用合法**。`Book` 的类字段里引用了后面才定义的 `BookStore`，因为类字段
 *    在 resolve 期才求值（`Entity._createDeclaredProps()` 是 `new ctor()` 之后
 *    `for (const p in instance)`）。用户示例里那条注释是对的。
 * 2. **`m2o` 只能传实例，不能传 lambda**。`prop.m2o(() => X)` 只给递归自关联用，
 *    普通关系会抛 `Lambda argument can only be used for recursive assocaitions`。
 */
export const AssocBook = model('AssocBookHandwritten', 'id', class {
  id: unknown = prop.i64().asString()
  name: unknown = prop.str(50)
  edition: unknown = prop.i32()
  price: unknown = prop.num(10, 2)
  store: unknown = prop.m2o(AssocBookStore)
}, (ctx) => {
  ctx.table('loader_assoc_book')
})

export const AssocBookStore = model('AssocBookStoreHandwritten', 'id', class {
  id: unknown = prop.i64().asString()
  name: unknown = prop.str(100)
  // 夹具按用户示例把属性声明成 `unknown`，ts-grm 因此看不到 `store` 的 m2o 契约；
  // 运行期按属性名解析，与 `backend/model-loader.ts` 的生成路径一样窄化这一位。
  books: unknown = prop.o2m(AssocBook).mappedBy('store' as never)
}, (ctx) => {
  ctx.table('loader_assoc_store')
})
