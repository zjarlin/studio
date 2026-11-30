import type { ModelSpec } from '../../backend/index.ts'

/**
 * 关联那一半的**元数据**：与 `loader-assoc-handwritten.ts` 逐字等价。
 *
 * 顺序刻意写成「Book 先、Store 后」，且 `Book.store` 指向**后面**才声明的 `Store`
 * —— 这正是用户示例里的顺序无关性。若实现把「按名字取目标模型」放在 `model()`
 * 之前，这里会抛 `The associated model must be specified`。
 */
export const ASSOC_SPECS: ReadonlyArray<ModelSpec> = [
  {
    name: 'AssocBook',
    tableName: 'loader_assoc_book',
    idKey: 'id',
    columns: [
      { property: 'id', column: { p: 'i64' } },
      { property: 'name', column: { p: 'str', length: 50 } },
      { property: 'edition', column: { p: 'i32' } },
      { property: 'price', column: { p: 'num', precision: 10, scale: 2 } },
    ],
    associations: [{ kind: 'm2o', property: 'store', target: 'AssocBookStore' }],
  },
  {
    name: 'AssocBookStore',
    tableName: 'loader_assoc_store',
    idKey: 'id',
    columns: [
      { property: 'id', column: { p: 'i64' } },
      { property: 'name', column: { p: 'str', length: 100 } },
    ],
    associations: [{ kind: 'o2m', property: 'books', target: 'AssocBook', mappedBy: 'store' }],
  },
]
