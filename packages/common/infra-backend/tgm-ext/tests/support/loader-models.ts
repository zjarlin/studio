import { buildModelsFromSpecs, type ModelSpec } from '../../backend/index.ts'

/**
 * 元数据那一半：与 `loader-handwritten.ts` 声明同一张表。
 *
 * 单独一个模块而不是写在用例里 —— `EntityManager.of(baseDir, './x.ts')` 会把文件
 * import 进进程读进程级注册表，用例文件自己再被 import 一次就会注册两遍。
 */
export const LOADER_BOOK: ModelSpec = {
  name: 'LoaderBookSpec',
  tableName: 'loader_book',
  idKey: 'id',
  columns: [
    { property: 'id', column: { p: 'i64' } },
    { property: 'name', column: { p: 'str', length: 50 } },
    { property: 'edition', column: { p: 'i32' } },
    { property: 'price', column: { p: 'num', precision: 10, scale: 2 } },
    { property: 'onSale', column: { p: 'bool-nullable' }, nullable: true },
  ],
}

buildModelsFromSpecs([LOADER_BOOK])
