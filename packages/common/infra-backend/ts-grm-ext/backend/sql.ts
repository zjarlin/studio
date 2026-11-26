/**
 * 把「带别名的属性名」翻译成真实列名。
 *
 * ## 这是本垫片存在的核心理由
 *
 * 待迁移的 Service 里，SQL 片段是按**属性名**写的：
 *
 * ```ts
 * .addSelect('c.componentKey', 'component_key')
 * .where('CAST(n.sourceId AS TEXT) = :id', { id })
 * ```
 *
 * TypeORM 之所以让这种写法成立，是因为它持有实体元数据、会在拼语句时把
 * `c.componentKey` 换成 `c.component_key`。垫片要提供同一层翻译，否则生成的 SQL
 * 会指向一个不存在的列 —— 而这类错误只有真连库才暴露，单测全绿。
 *
 * ## 三种必须区分的 token
 *
 * | 形状 | 处理 |
 * | --- | --- |
 * | `alias.prop` | 查别名对应的实体形状，把 `prop` 换成列名 |
 * | `'...'` 字符串字面量 | **整段不动**（`'12:30'`、`'PRODUCT'` 里没有列名） |
 * | `::type` / `-- 注释` / `/* *\/` | 整段不动 |
 *
 * 除此之外的裸标识符（`CAST`、`TEXT`、`AS`、函数名、已经写下划线的列名）都不动：
 * 它们不是「别名.属性」形状，或者已经写成了列名。**不做**「把驼峰裸标识符也翻成
 * 蛇形」这种猜测 —— 那会把 `jsonb_typeof` 之类的东西一起改掉。
 *
 * ## 别名的来源
 *
 * 调用方在 `createQueryBuilder(alias)` 时给了主别名，`innerJoin(...)` 时给了
 * 关联别名。每一步都带实体名，所以别名 → 实体形状的映射是**显式**的：
 * `{ c: IotComponentCatalog, n: IotNode, r: BaseNodeRelation }`。
 * 没有这个映射的 `x.y` 原样保留（落回「调用方已经写成列名」这条假设）。
 */
import { columnOrAsIs, shapeOf, type EntityShape } from './entity.ts'

/** 别名 → 实体形状。由调用链逐步填满。 */
export type AliasMap = Map<string, EntityShape>

/**
 * 逐个 token 扫描并翻译 `alias.prop`。
 *
 * 只在 `enable` 为真时做翻译：`update()` / `delete()` 之后、`where()` 之前，
 * 调用方写的是**裸列名**（`owner_id`、`from_node_id`），没有别名可查。
 * 那里靠 `columnOrAsIs` 的「写下划线就当列名」规则已经够了，交给
 * {@link translateBare} 处理。
 */
export function translateAliased(statement: string, aliases: AliasMap): string {
  let out = ''
  let index = 0
  while (index < statement.length) {
    const char = statement[index]!
    // 字符串字面量：整段复制。
    if (char === "'") {
      const end = skipString(statement, index)
      out += statement.slice(index, end)
      index = end
      continue
    }
    // 类型转换：`::text` 整段复制（`text` 不是别名）。
    if (char === ':' && statement[index + 1] === ':') {
      out += '::'
      index += 2
      while (index < statement.length && /[A-Za-z0-9_]/.test(statement[index]!)) {
        out += statement[index]
        index += 1
      }
      continue
    }
    // 行注释与块注释：整段复制（注释里可能写着 `see c.foo`）。
    if (char === '-' && statement[index + 1] === '-') {
      while (index < statement.length && statement[index] !== '\n') {
        out += statement[index]
        index += 1
      }
      continue
    }
    if (char === '/' && statement[index + 1] === '*') {
      const end = statement.indexOf('*/', index + 2)
      const stop = end < 0 ? statement.length : end + 2
      out += statement.slice(index, stop)
      index = stop
      continue
    }
    // 标识符：可能是 `alias.prop`。
    if (/[A-Za-z_]/.test(char)) {
      const start = index
      while (index < statement.length && /[A-Za-z0-9_]/.test(statement[index]!)) index += 1
      const head = statement.slice(start, index)
      if (statement[index] === '.') {
        const propStart = index + 1
        let propEnd = propStart
        while (propEnd < statement.length && /[A-Za-z0-9_]/.test(statement[propEnd]!)) propEnd += 1
        const prop = statement.slice(propStart, propEnd)
        const shape = aliases.get(head)
        if (shape !== undefined && prop !== '' && !/^\d/.test(prop)) {
          out += `${head}.${columnOrAsIs(shape, prop)}`
          index = propEnd
          continue
        }
        // 不是已知别名：`alias.prop` 原样保留（含 `1.5` 这类数字字面量的前半段）。
        out += head
        if (propEnd > propStart) {
          out += `.${prop}`
          index = propEnd
        }
        continue
      }
      out += head
      continue
    }
    out += char
    index += 1
  }
  return out
}

/**
 * `update()` / `delete()` 之后的裸列名翻译。
 *
 * 只翻「驼峰且不含下划线」的裸标识符，且必须**恰好是某个属性的名字**才动：
 *
 * - `owner_id`（已写下划线）→ 不动；
 * - `revision`（属性名与列名同形，`columnOf` 恒等）→ 启发式改与不改结果相同；
 * - `ownerId`（属性名）→ 改成 `owner_id`；
 * - `CAST` / `TEXT` / `AS` / `NULL`（大写关键字或函数名）→ 不动。
 *
 * 判据是「形状表里有没有这个属性的**列名映射**，且不等于自身」—— 这比「看见驼峰就转」
 * 保守得多：后者会把 `getJsonValue` 这类函数名一起改掉，而那个错误只在某个特定
 * 端点上出现。
 */
export function translateBare(statement: string, shapes: readonly EntityShape[]): string {
  const map = new Map<string, string>()
  for (const shape of shapes) {
    for (const [prop, column] of Object.entries(shape.columns)) {
      if (prop !== column) map.set(prop, column)
    }
  }
  if (map.size === 0) return statement

  let out = ''
  let index = 0
  while (index < statement.length) {
    const char = statement[index]!
    if (char === "'") {
      const end = skipString(statement, index)
      out += statement.slice(index, end)
      index = end
      continue
    }
    if (/[A-Za-z_]/.test(char)) {
      const start = index
      while (index < statement.length && /[A-Za-z0-9_]/.test(statement[index]!)) index += 1
      const word = statement.slice(start, index)
      // 前面紧邻 `.` 说明它已经是 `alias.prop` 的后半段（上一轮已处理），不动。
      const afterDot = start > 0 && statement[start - 1] === '.'
      out += afterDot ? word : (map.get(word) ?? word)
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** 从 `start` 处的单引号开始，返回字面量结束后的下标（`''` 是转义）。 */
function skipString(statement: string, start: number): number {
  let index = start + 1
  while (index < statement.length) {
    if (statement[index] !== "'") {
      index += 1
      continue
    }
    if (statement[index + 1] === "'") {
      index += 2
      continue
    }
    return index + 1
  }
  return statement.length
}

/** 供 `createQueryBuilder(alias, entityName)` 造别名映射用。 */
export function aliasOf(aliases: AliasMap, alias: string, entityName: string): EntityShape {
  const shape = shapeOf(entityName)
  aliases.set(alias, shape)
  return shape
}
