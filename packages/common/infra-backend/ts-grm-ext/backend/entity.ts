/**
 * 实体名 → 表名 / 列名的翻译。
 *
 * ## 为什么需要这一层
 *
 * 待迁移的 Service 里写的是 `c.componentKey`（**属性名**），而库里的列名是
 * `component_key`。TypeORM 的 QueryBuilder 之所以能让这种写法成立，是因为它持有
 * 实体元数据、会替你把属性名换成列名。`grm-db` 的读侧端口（`queries()`）已经
 * 不需要这一步 —— 它按属性名投影。但**本垫片服务的是还没搬完的代码**，所以必须
 * 自己提供同一层翻译。
 *
 * ## 顺序：先查已注册模型，再回落 snake_case
 *
 * 两段式而不是「只查注册表」：
 *
 * 1. 宿主按 `model-registry.ts` 注册的模型里，`SystemConfig.key → config_key` 这种
 *    例外是权威的（那是 `ColumnSpec.name` 显式写的）；
 * 2. 没注册（或没走 `grm-db` 的单元测试）时回落到本包的登记表（`registry.ts`，
 *    由装配处 `useEntityShapes()` 灌入）—— 那份仍是「声明里的列名」；
 * 3. 连登记都没有时回落到 `columnNameOf()` —— 与 `entity-model` 声明时算列名用的
 *    是**同一个函数**，所以「声明里叫什么」与「这里推出的叫什么」不会分叉。
 *
 * 顺序反过来的症状是：例外列被推成 `key`，SQL 里出现一个不存在的列；而那类错误
 * 只有真连库才暴露。
 */
import { columnNameOf } from '@zjarlin/entity-model/backend'
import { descriptorOfModelNamed } from '@zjarlin/grm-db/backend'
import { fallbackShapeOf } from './registry.ts'

/** 一份实体名对应的翻译表（表名 + 属性名 → 列名）。 */
export interface EntityShape {
  readonly name: string
  readonly tableName: string
  /** 属性名 → 列名。 */
  readonly columns: Readonly<Record<string, string>>
}

/**
 * 取一个实体名的形状。
 *
 * 找不到注册模型时**不抛错**是刻意的：垫片的用例与「只声明了实体、没注册进宿主」
 * 的功能包都要能用。回落到「表名 = snake_case(实体名)、列名 = snake_case(属性名)」
 * 与 `entity-model` 的默认规则逐字一致（`defineEntity` 就是这么算的），所以回落本身
 * 不引入第二套命名观。
 */
export function shapeOf(entityName: string): EntityShape {
  const descriptor = descriptorOfModelNamed(entityName)
  if (descriptor !== undefined) {
    const columns: Record<string, string> = {}
    for (const [prop, column] of Object.entries(descriptor.columns)) {
      columns[prop] = column.name
    }
    return { name: descriptor.name, tableName: descriptor.tableName, columns }
  }
  return fallbackShapeOf(entityName)
}

/** 属性名 → 列名；未登记的属性按 `columnNameOf()` 推。 */
export function columnOf(shape: EntityShape, prop: string): string {
  return shape.columns[prop] ?? columnNameOf(prop)
}

/** 已经把列名写好的属性（例如 `b.capability_key`）原样返回。 */
export function columnOrAsIs(shape: EntityShape, prop: string): string {
  // 带下划线的写法一定是列名：本仓的属性名里没有下划线（`columnNameOf` 的推导方向
  // 是「驼峰 → 蛇形」），所以这一条判断不会把属性名误判成列名。
  if (prop.includes('_')) return prop
  return columnOf(shape, prop)
}
